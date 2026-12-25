import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { Check, Clipboard, ExternalLink, Maximize2, Minimize2, RefreshCw, Send } from 'lucide-react'
import { type Apply, useApp } from './context'
import { account, getImages, loadState } from './storage'
import {
  type Attempt, type Delivery, type State, type StoredGrade, checkGrade, formatError, id,
  imageRefs, imageUrl, latestGrade, sameRecord, sum, gradeSchema,
} from './model'
import { appTool, canAttach, canMessage, modeNow, modes, openSite, panelChanged, panelRevision, panelSource, requestGrading, requestMode, returnToChat } from './bridge'
import {
  type ReviewAction, type ReviewRecord, type Receipt, completeRecord, connected, feedSchema, gradingRequest, inPanel,
  onSite, receiptSchema, reviewRecord, submissionLimit, uploadLimit,
} from './reviewProtocol'
import { copy } from './export'

async function action<T>(request: ReviewAction, validator: z.ZodType<T>) {
  if (inPanel) return validator.parse(await appTool('studyloop_workspace', { account, request }))
  if (!onSite || !account) throw Error('请在已登录的 StudyLoop 原站打开。')
  const r = await fetch('/api/studyloop/review', {
    method: 'POST', headers: { 'Content-Type':'application/json', 'X-StudyLoop-Account':account },
    body: JSON.stringify(request), credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(35000),
  })
  const data = await r.json().catch(() => null)
  if (!r.ok) throw Error(data?.error || '无法同步答卷，请检查网络后重试。')
  return validator.parse(data)
}

// The private grading copy is size-bounded. The original IndexedDB image is never replaced.
export async function reviewImage(url: string) {
  if (url.length <= uploadLimit && /^data:image\/(png|jpeg|webp);/.test(url)) return url
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('此浏览器无法生成图片批改副本。')
  for (const max of [2400, 1920, 1580, 1280, 1024, 800]) {
    const scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight))
    canvas.width = Math.max(1,Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1,Math.round(image.naturalHeight * scale))
    ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
    const dataUrl = canvas.toDataURL('image/jpeg',.87)
    if (dataUrl.length <= uploadLimit) return dataUrl
  }
  throw Error('图片无法缩至同步上限，请使用原图 ZIP 批改。')
}
function setDelivery(apply: Apply, attemptId: string, delivery: Delivery) {
  return apply(state => {
    const local = state.attempts.find(a => a.id === attemptId)
    if (!local?.submittedAt || (local.delivery && local.delivery.gradingId !== delivery.gradingId))
      throw Error('答卷已变更，无法关联批改。')
    if (local.delivery?.phase === 'graded') return state
    return { ...state, attempts: state.attempts.map(a => a.id === attemptId ? { ...a, delivery } : a) }
  })
}
function addGrade(state: State, attemptId: string, grade: StoredGrade): State {
  const attempt = state.attempts.find(a => a.id === attemptId)
  if (attemptId !== grade.attemptId || !attempt || attempt.delivery?.gradingId !== grade.gradingId)
    throw Error('返回的批改 ID 与当前答卷不匹配。')
  const existing = state.grades.find(g => g.gradingId === grade.gradingId)
  if (existing && !sameRecord(gradeSchema.parse(existing),gradeSchema.parse(grade))) throw Error('批改 ID 对应的内容发生冲突。')
  if (!existing) checkGrade(state, grade)
  return { ...state,
    grades: existing ? state.grades : [...state.grades, grade].sort((a,b) => a.importedAt.localeCompare(b.importedAt)),
    attempts: state.attempts.map(a => a.id === attemptId ? { ...a, delivery:{ gradingId:grade.gradingId, phase:'graded' as const } } : a),
  }
}
async function receive(apply: Apply, receipt: Receipt) {
  if (!receipt.grade) return false
  await apply(state => addGrade(state, receipt.attemptId, receipt.grade!))
  return true
}
const active = new Set<string>()
export async function sendForReview(attempt: Attempt, apply: Apply, trigger:'expiry'|'confirm'|'retry'='expiry') {
  if (!connected || active.has(attempt.id)) return
  const gradingId = attempt.delivery?.gradingId ?? id()
  const attemptId = attempt.id
  const revision = panelRevision()
  active.add(attemptId)
  let synced = attempt.delivery?.synced ?? false
  const step = (phase: Delivery['phase'], reason?: string) => setDelivery(apply,attemptId,{gradingId,phase,synced,reason:reason?.slice(0,950)})
  try {
    // A saved receipt can be sent directly during the click, without replaying
    // uploads and submission or waiting for an async tool call before ui/message.
    if (inPanel && trigger==='retry' && synced && attempt.delivery && canMessage()) {
      const origin=panelSource(account,attempt.examId)
      if (origin==='other' || attempt.delivery.blockedBySource) return
      await requestGrading(gradingRequest(attemptId,gradingId),[])
      await step('sent')
      if (revision===panelRevision()) void returnToChat().catch(()=>undefined)
      return
    }
    const running = await step('pending')
    if (running.grades.some(g => g.gradingId === gradingId)) return
    const record = completeRecord(attempt)
    if (new TextEncoder().encode(JSON.stringify(record)).length > submissionLimit) throw Error('题图或文字过长，请导出 PDF 或 ZIP 在原对话批改。')
    const refs = imageRefs({attempts:[record],corrections:[]})
    const forMessage: {label:string;dataUrl:string}[] = []
    let total = 0
    for (const ref of refs) {
      const input = (await getImages([ref.id])).get(ref.id)
      if (!input) throw Error('无法读取图片 ' + ref.name + '。请检查本地备份。')
      const dataUrl = await reviewImage(input)
      const reply = await action({action:'upload',attemptId,imageId:ref.id,dataUrl},z.object({imageId:z.string()}))
      if (reply.imageId !== ref.id) throw Error('图片 ID 与回执不符。')
      total += dataUrl.length
      if (inPanel && canAttach() && total < 550000) {
        const q = record.snapshot.exam.questions.find(q => {
          const a = record.answers[q.id]
          return a.images.some(r => r.id === ref.id) || Object.values(a.parts).some(p => p.images.some(r => r.id === ref.id))
        })!
        const part = q.parts.find(p => record.answers[q.id].parts[p.id].images.some(i => i.id === ref.id))
        forMessage.push({label: q.id + (part ? ' 小问 ' + part.id : '') + ' 手写图 ' + ref.id + ' 旋转 ' + ref.rotation + '°', dataUrl})
      }
    }
    const receipt = await action({action:'submit',attempt:record,gradingId}, receiptSchema)
    if (receipt.attemptId !== attemptId || receipt.gradingId !== gradingId) throw Error('交卷回执与本地答卷不匹配。')
    synced = true
    if (await receive(apply,receipt)) return
    if (!inPanel) return await step('ready','网页无法直接向聊天发消息。复制批改请求，粘贴到原对话，评分会自动同步。')
    const match=panelSource(account,record.examId,receipt.sourceMatch)
    if (match === 'other') return await setDelivery(apply,attemptId,{gradingId,phase:'ready',synced,
      blockedBySource:true,reason:'当前对话与试卷来源不同，请回到来源聊天。'})
    if (!canMessage()) return await step('ready','客户端未开放消息发送，请复制请求到来源聊天。')
    // An interactive confirmation authorizes an ID-only request to the active chat.
    // Do not make this inference for timer expiry or unbound imports. The server
    // verifies the original session on both read and save before disclosing content.
    const confirmedBound = trigger==='confirm' && receipt.source.bound && attempt.chatSource?.bound
    if (match === 'unknown' && trigger!=='retry' && !confirmedBound)
      return await step('ready','面板没有收到来源标识。若这里是原对话，点「发送到当前聊天」即可。')
    await step('sending')
    if (revision!==panelRevision() || panelSource(account,record.examId,receipt.sourceMatch)!==match)
      return await step('ready','答题面板已切换。请在原对话中重新请求批改。')
    // If only the launch confirmed this chat, send opaque IDs. The model's
    // get_studyloop_submission call rechecks the session before returning any images.
    const attachments=receipt.sourceMatch==='current' && total<550000 ? forMessage : []
    await requestGrading(gradingRequest(attemptId,gradingId), attachments)
    await step('sent')
    if (revision===panelRevision()) void returnToChat().catch(()=>undefined)
  } catch (e) {
    const reason = formatError(e) || '同步失败，请检查连接。'
    await step('failed',reason)
    throw e
  } finally { active.delete(attemptId) }
}

async function syncOne(attemptId: string, apply: Apply, cursor?: { key: 'submissions' | 'grades'; value: number }) {
  const local = (await loadState(false)).attempts.find(a => a.id === attemptId)
  const data: ReviewRecord = await action({action:'read',attemptId},reviewRecord)
  if (data.attemptId !== attemptId || data.attempt.id !== attemptId) throw Error('远端答卷 ID 不匹配。')
  const images: { id:string; dataUrl:string }[] = []
  if (!local) {
    for (const ref of imageRefs({attempts:[data.attempt],corrections:[]})) {
      const img = await action({action:'image',attemptId,imageId:ref.id},z.object({dataUrl:imageUrl}))
      images.push({id:ref.id,dataUrl:img.dataUrl})
    }
  }
  const restored: Attempt = { ...data.attempt, chatSource:data.source,
    delivery:{gradingId:data.gradingId,phase:'ready',synced:true,reason:'已保存答卷，可回原对话请求批改。'} }
  await apply(state => {
    const existing = state.attempts.find(a => a.id === attemptId)
    if (existing && (!existing.submittedAt || !sameRecord(completeRecord(existing),data.attempt)
      || (existing.delivery && existing.delivery.gradingId !== data.gradingId)))
      throw Error('本机同 ID 答卷与云端不同。已保留本机记录，请检查备份。')
    const verifiedHere = inPanel && panelSource(account,data.attempt.examId,data.sourceMatch)==='current'
    const next = existing ? { ...state, attempts: state.attempts.map(a => a.id === attemptId &&
      (!a.delivery || (a.delivery.blockedBySource && verifiedHere)) ? { ...a, delivery:restored.delivery } : a) }
      : { ...state, attempts:[...state.attempts,restored] }
    const merged = data.grade ? addGrade(next,attemptId,data.grade) : next
    if (!cursor) return merged
    const sync = state.reviewSync ?? {submissions:0,grades:0}
    return { ...merged, reviewSync: { ...sync,[cursor.key]: Math.max(sync[cursor.key],cursor.value) } }
  }, images)
  return data
}
export async function restoreAttempt(attemptId: string, apply: Apply) {
  return syncOne(attemptId,apply)
}
export function useReviewFeed(ready: boolean, apply: Apply) {
  const busy = useRef(false)
  const [issue,setIssue] = useState('')
  const sync = useCallback(async () => {
    if (!ready || !connected || busy.current || document.hidden) return
    busy.current = true
    try {
      const state = await loadState(false)
      if (inPanel) {
        const waiting = state.attempts.filter(a => a.delivery && a.delivery.phase !== 'graded' && a.delivery.phase !== 'pending')
        for (const a of waiting.slice(-10)) {
          if (a.delivery?.phase === 'failed' && !a.delivery.synced) continue
          const receipt = await action({action:'status',attemptId:a.id},receiptSchema)
          if (receipt.attemptId !== a.id || receipt.gradingId !== a.delivery!.gradingId) throw Error('回执 ID 不匹配。')
          if (receipt.grade) await receive(apply,receipt)
        }
      } else {
        const cursor = state.reviewSync ?? {submissions:0,grades:0}
        const changes = await action({ action:'feed',...cursor },feedSchema)
        for (const key of ['submissions','grades'] as const) {
          for (const entry of changes[key]) await syncOne(entry.attemptId,apply,{key,value:entry.sequence})
        }
      }
      setIssue('')
    } catch (e) { setIssue(formatError(e)) }
    finally { busy.current = false }
  }, [ready,apply])
  useEffect(() => {
    if (!ready || !connected) return
    void sync()
    window.addEventListener('focus',sync)
    document.addEventListener('visibilitychange',sync)
    window.addEventListener('studyloop-check-grades',sync)
    const timer = window.setInterval(sync, 12000)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus',sync)
      document.removeEventListener('visibilitychange',sync)
      window.removeEventListener('studyloop-check-grades',sync)
    }
  },[ready,sync])
  return { sync, issue }
}
export function SourceLabel({attempt}:{attempt:Attempt}) {
  const {toast} = useApp()
  const source = attempt.chatSource
  const text = source?.url ? '打开来源聊天' : source?.bound ? '已绑定来源聊天' : source?.cloud ? '来源会话未确认' : '本地试卷'
  if (!source?.url) return <span className="source-label">{text}</span>
  return <a className="source-label" href={source.url} target="_blank" rel="noopener noreferrer" onClick={e=>{
    if (inPanel) {e.preventDefault(); void openSite(source.url!).catch(e=>toast(formatError(e),true))}
  }}>{text}<ExternalLink size={14}/></a>
}
export function FocusButton() {
  const {toast} = useApp()
  const [,refresh] = useState(0)
  const full = inPanel ? modeNow() === 'fullscreen' : Boolean(document.fullscreenElement)
  useEffect(() => {
    const update = () => refresh(n => n+1)
    window.addEventListener(panelChanged,update)
    document.addEventListener('fullscreenchange',update)
    return () => {window.removeEventListener(panelChanged,update);document.removeEventListener('fullscreenchange',update)}
  },[])
  const toggle = async () => {
    try {
      if (inPanel) await requestMode(full ? 'inline' : 'fullscreen')
      else if (full) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch (err) { toast(inPanel ? formatError(err) : '此浏览器不支持全屏，请在独立浏览器中打开。',true) }
  }
  const label = full ? '退出专注模式' : '专注模式'
  if (inPanel && !modes().includes(full ? 'inline' : 'fullscreen')) return null
  return <button type="button" className="icon" title={label} aria-label={label} onClick={toggle}>
    {full ? <Minimize2 size={17}/> : <Maximize2 size={17}/>}
  </button>
}
export function ReviewStatus({attempt,onManual}:{attempt:Attempt;onManual?:()=>void}) {
  const {state,apply,go,toast}=useApp()
  const [busy,setBusy]=useState(false)
  const grade=latestGrade(state,attempt.id)
  const delivery=attempt.delivery
  const phase=delivery?.phase
  const send = async () => {
    setBusy(true)
    try { await sendForReview(attempt,apply,'retry') }
    catch(e){toast(formatError(e),true)}
    finally { setBusy(false) }
  }
  const check = async () => {
    setBusy(true)
    try {
      const result=await action({action:'status',attemptId:attempt.id},receiptSchema)
      if (result.attemptId !== attempt.id || result.gradingId !== delivery?.gradingId) throw Error('答卷回执 ID 不匹配。')
      if (!await receive(apply,result)) {
        if (!delivery.synced) await setDelivery(apply,attempt.id,{gradingId:result.gradingId,phase:'ready',synced:true,reason:'已找到这份答卷，请回原聊天批改。'})
        toast('还没有收到批改结果。')
      }
    } catch (e) { toast(formatError(e),true) }
    finally {setBusy(false)}
  }
  if(grade) return onManual ? null : <section className="review-bar graded"><strong><Check size={17}/>已批改 · {sum(grade.results.map(r=>r.score))} 分</strong>
    <button className="text-button" onClick={()=>go('results/'+attempt.id)}>查看评分明细</button>
    <button className="text-button" onClick={()=>go('wrongs')}>查看错题本</button></section>
  const canSync=connected && Boolean(attempt.chatSource?.cloud || delivery)
  const working=active.has(attempt.id) || busy
  const status=phase==='failed' ? '批改请求未完成' : phase==='sent' ? '已请求批改，等待回执' :
    phase==='ready' ? '答卷已同步' : working ? '正在同步答卷' : '已交卷，待批改'
  const source=inPanel ? panelSource(account,attempt.examId) : 'unknown'
  const blocked=source==='other' || delivery?.blockedBySource
  const readyToSend=inPanel && canMessage() && phase==='ready' && delivery?.synced && !blocked
  const reason=blocked ? '当前对话与试卷来源不同，请回到来源聊天。' : phase==='sent' ? '客户端已接受请求，收到评分后自动更新。'
    : readyToSend ? '答卷已保存。点「发送到当前聊天」即可批改，无需重新交卷。'
    : delivery?.reason || (!working && phase && phase!=='graded' ? '操作可能已中断。请先查询结果，再决定是否重试。' : '')
  return <section className="review-bar" aria-label="批改进度">
    <div className="grow" role="status"><strong>{status}</strong>{reason && <p className="meta">{reason}</p>}{attempt.chatSource?.url && <SourceLabel attempt={attempt}/>}</div>
    <div className="actions wrap">
      {canSync && !blocked && (!delivery || phase!=='ready' || readyToSend) &&
        <button className={readyToSend?'btn primary small':'btn small'} disabled={working} onClick={send}><Send size={15}/>{delivery ? phase==='ready' ? '发送到当前聊天' : '重试批改' : '同步并请求批改'}</button>}
      {canSync && delivery && !working && <>
        {delivery.synced && <button className={inPanel?'btn small':'btn primary small'} onClick={()=>void copy(gradingRequest(attempt.id,delivery.gradingId)).then(()=>toast('已复制，请粘贴到原聊天。')).catch(e=>toast(formatError(e),true))}><Clipboard size={15}/>复制批改请求</button>}
        <button className="btn small" onClick={check}><RefreshCw size={15}/>查询结果</button>
      </>}
      <button className="btn small" onClick={onManual ?? (()=>go('results/'+attempt.id+'?tab=manual'))}>手动批改</button>
    </div>
  </section>
}
