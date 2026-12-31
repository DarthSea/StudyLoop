import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'
import { Check, Clipboard, ExternalLink, Maximize2, Minimize2, RefreshCw, Send } from 'lucide-react'
import { type Apply, useApp } from './context'
import { account, getImages, loadState, singleImageSubmit } from './storage'
import {
  type Attempt, type Delivery, type State, type StoredGrade, checkGrade, formatError, id,
  imageRefs, imageUrl, latestGrade, sameRecord, sum, gradeSchema,
} from './model'
import { appTool, canAttach, canMessage, modeNow, modes, openSite, panelChanged, panelRevision, panelSource, requestGrading, requestMode, returnToChat, UnconfirmedMessage } from './bridge'
import {
  type ReviewAction, type ReviewRecord, type Receipt, completeRecord, connected, directAi, feedSchema, gradingRequest, inPanel,
  onSite, receiptSchema, reviewRecord, singleSubmitLimit, submissionLimit, uploadLimit,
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
// Check this while holding the existing IndexedDB write transaction. A second
// tab can pick up the same pending answer, but only one can claim the message.
async function setDelivery(apply: Apply, attemptId: string, delivery: Delivery, ownsSend=false) {
  let changed=false
  const saved=await apply(state => {
    const local = state.attempts.find(a => a.id === attemptId)
    if (!local?.submittedAt || (local.delivery && local.delivery.gradingId !== delivery.gradingId))
      throw Error('答卷已变更，无法关联批改。')
    const phase=local.delivery?.phase
    if (phase==='graded'||phase==='sent'||(phase==='sending'&&!ownsSend))return state
    if(local.delivery?.blockedBySource&&!delivery.blockedBySource)return state
    changed=true
    return { ...state, attempts: state.attempts.map(a => a.id === attemptId ? { ...a, delivery } : a) }
  })
  return changed?saved:undefined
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
// An immutable attempt has already been saved. Progress changes must not rewrite
// the whole workspace or touch the original images in IndexedDB.
type Transfer = {text:string;done?:number;total?:number}
const progress = new Map<string,Transfer>()
const listeners = new Set<()=>void>()
function report(id:string, text?:string, done?:number, total?:number) {
  if(text===undefined)progress.delete(id)
  else progress.set(id,{text,done,total})
  for(const listener of listeners)listener()
}
function subscribeProgress(listener:()=>void) {
  listeners.add(listener)
  return ()=>{listeners.delete(listener)}
}

const uploadReceipt=z.object({imageId:z.string()})
const uploadBatchSize=3
async function uploadCopies(record:ReturnType<typeof completeRecord>, serial:boolean, singleBudget:number) {
  const refs=imageRefs({attempts:[record],corrections:[]})
  const attachments:{label:string;dataUrl:string}[]=[]
  const batchSize=serial?1:uploadBatchSize
  let image:{imageId:string;dataUrl:string}|undefined
  let done=0,total=0
  const update=()=>report(record.id,'手写图已同步 '+done+' / '+refs.length+' 张',done,refs.length)
  if(refs.length)update()
  for(let offset=0;offset<refs.length;offset+=batchSize){
    const batch=refs.slice(offset,offset+batchSize)
    const originals=await getImages(batch.map(ref=>ref.id))
    // Bound decoded image memory as well as concurrent requests. Let one copy
    // decode/encode at a time, while earlier uploads are in flight.
    let failure=''
    function fail(i:number,error:unknown){
      if(failure)return
      failure='第 '+(offset+i+1)+' 张手写图未能同步。'+formatError(error)
      report(record.id,'手写图同步中断，正在等待本组回执…')
    }
    const copies:string[]=[],uploads:Promise<void>[]=[]
    for(const [i,ref] of batch.entries()){
      if(failure)break
      try{
        const input=originals.get(ref.id)
        if(!input)throw Error('无法读取图片 '+ref.name+'。请检查本地备份。')
        const dataUrl=await reviewImage(input)
        if(failure)break
        copies.push(dataUrl)
        if(refs.length===1&&dataUrl.length<singleBudget){
          image={imageId:ref.id,dataUrl}
          break
        }
        // Attach rejection handlers before the next decode, which can be slow.
        uploads.push(action({action:'upload',attemptId:record.id,imageId:ref.id,dataUrl},uploadReceipt)
          .then(reply=>{
            if(reply.imageId!==ref.id)throw Error('图片 ID 与回执不符。')
            done++
            if(!failure)update()
          }).catch(error=>fail(i,error)))
      }catch(error){fail(i,error)}
    }
    // Do not expose Retry or start another batch while an earlier request could
    // still be writing the same image ID.
    await Promise.all(uploads)
    if(failure)throw Error(failure+' 已同步 '+done+' / '+refs.length+' 张，原图仍在本机。')
    if(!inPanel||!canAttach()||total>=550000)continue
    for(const [i,dataUrl] of copies.entries()){
      total+=dataUrl.length
      if(total>=550000){attachments.length=0;break}
      const ref=batch[i]
      const q=record.snapshot.exam.questions.find(q=>{
        const a=record.answers[q.id]
        return a.images.some(r=>r.id===ref.id)||Object.values(a.parts).some(p=>p.images.some(r=>r.id===ref.id))
      })!
      const part=q.parts.find(p=>record.answers[q.id].parts[p.id].images.some(r=>r.id===ref.id))
      attachments.push({label:q.id+(part?' 小问 '+part.id:'')+' 手写图 '+ref.id+' 旋转 '+ref.rotation+'°',dataUrl})
    }
  }
  if(!image&&done!==refs.length)throw Error('手写图回执不完整，请重试同步。')
  return {image,attachments:attachments.length===refs.length?attachments:[]}
}
// A previous submit may have committed even when the response was lost.
// A matching ID by itself does not prove that a restored local answer is identical.
async function priorReceipt(record:ReturnType<typeof completeRecord>,gradingId:string,known:boolean) {
  let remote:ReviewRecord
  try{
    remote=await action({action:'read',attemptId:record.id},reviewRecord)
  }catch(error){
    // A partial upload has no submission to read. Retry through the complete,
    // idempotent upload + submit path. Never downgrade a confirmed receipt.
    if(known)throw error
    return
  }
  if(remote.attemptId!==record.id||remote.gradingId!==gradingId||!sameRecord(remote.attempt,record))
    throw Error('这份云端答卷与本机记录不符，已停止发送。请核对原答卷。')
  return remote
}

export async function sendForReview(attempt: Attempt, apply: Apply, trigger:'expiry'|'confirm'|'retry'='expiry') {
  const local=attempt.delivery
  const attemptId=attempt.id
  if(!connected||progress.has(attemptId)||local?.blockedBySource||
    local?.phase==='graded'||local?.phase==='sent'||local?.phase==='sending')return
  const gradingId=local?.gradingId??id()
  const revision=panelRevision()
  const retry=trigger==='retry'
  const known=local?.synced===true
  let synced=false,ownsSend=false,accepted=false
  const step=(phase:Delivery['phase'],reason?:string,blockedBySource?:boolean)=>
    setDelivery(apply,attemptId,{gradingId,phase,synced,reason:reason?.slice(0,950),blockedBySource},ownsSend)
  report(attemptId,'正在准备答卷…')
  try {
    // Confirm and expiry already committed 'pending' together with the locked answers.
    // Keep the existing grading ID on an explicit retry or a deferred manual sync.
    if(!known&&(retry||local?.phase!=='pending')){
      const running=await step('pending')
      if(!running||running.grades.some(g=>g.gradingId===gradingId))return
    }
    const record=completeRecord(attempt)
    const size=new TextEncoder().encode(JSON.stringify(record)).length
    if(size>submissionLimit)
      throw Error('题图或文字过长，请导出 PDF 或 ZIP 在原对话批改。')
    let attachments:{label:string;dataUrl:string}[]=[]
    let receipt:Receipt|undefined
    if(known||(retry&&local&&imageRefs({attempts:[record],corrections:[]}).length)){
      report(attemptId,'正在核对上次交卷回执…')
      receipt=await priorReceipt(record,gradingId,known)
    }
    if(!receipt){
      // Some Apps hosts serialize tool requests. A user-initiated retry after an
      // incomplete upload falls back to one tool call at a time in the panel.
      // Reserve space for JSON keys, IDs and the RPC envelope. Never recompress
      // for the shortcut. Retries and old servers keep the original wire format.
      const budget=singleImageSubmit&&!retry?singleSubmitLimit-size-4096:0
      const copies=await uploadCopies(record,inPanel&&retry,budget)
      attachments=copies.attachments
      const image=copies.image
      report(attemptId,image?'正在同步手写图并核对答卷…':'正在核对答卷与图片…')
      receipt=await action({action:'submit',attempt:record,gradingId,...(image?{image}:{})},receiptSchema)
      if(image&&receipt.uploadedImageId!==image.imageId)throw Error('随卷手写图回执不符，请先查询同步结果。')
    }
    if(receipt.attemptId!==attemptId||receipt.gradingId!==gradingId)throw Error('交卷回执与本地答卷不匹配。')
    if(await receive(apply,receipt))return
    synced=true
    if(!inPanel)return await step('ready','网页无法直接向聊天发消息。复制批改请求，粘贴到原对话，评分会自动同步。')
    const match=panelSource(account,record.examId,receipt.sourceMatch)
    if(match==='other')return await step('ready','当前对话与试卷来源不同，请回到来源聊天。',true)
    if(!canMessage())return await step('ready','客户端未开放消息发送，请复制请求到来源聊天。')
    // Confirmation can authorize an ID-only request for an already bound paper.
    // Timer expiry and unbound imports still need explicit user action.
    const confirmedBound=trigger==='confirm'&&receipt.source.bound&&attempt.chatSource?.bound
    if(match==='unknown'&&!retry&&!confirmedBound)
      return await step('ready','面板没有收到来源标识。若这里是原对话，点「发送到当前聊天」即可。')
    report(attemptId,'答卷已同步，正在向来源聊天发送请求…')
    if(!await step('sending'))return
    ownsSend=true
    if(revision!==panelRevision()||panelSource(account,record.examId,receipt.sourceMatch)!==match)
      return await step('ready','答题面板已切换。请在原对话中重新请求批改。')
    // Host launch evidence alone only permits opaque IDs. The server rechecks
    // source and account before it returns any submission or accepts any grade.
    await requestGrading(gradingRequest(attemptId,gradingId),receipt.sourceMatch==='current'?attachments:[])
    accepted=true
    await step('sent')
    if(revision===panelRevision())void returnToChat().catch(()=>undefined)
  }catch(error){
    // Keep the durable send claim on an ambiguous timeout, even across reloads.
    if(accepted||error instanceof UnconfirmedMessage){
      await step('sending','请先检查原聊天或查询结果，系统不会重复发送。')
    }else await step('failed',formatError(error)||'同步失败，请检查连接。')
    throw error
  }finally{report(attemptId)}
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
export function ReviewStatus({attempt,onManual,grading}:{attempt:Attempt;onManual?:()=>void;grading?:boolean}) {
  const {state,apply,go,toast}=useApp()
  const [busy,setBusy]=useState(false)
  const activity=useSyncExternalStore(subscribeProgress,()=>progress.get(attempt.id))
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
      if(!delivery)return
      const result=delivery.synced?await action({action:'status',attemptId:attempt.id},receiptSchema)
        :await priorReceipt(completeRecord(attempt),delivery.gradingId,true)
      if (result?.attemptId !== attempt.id || result.gradingId !== delivery.gradingId) throw Error('答卷回执 ID 不匹配。')
      if (!await receive(apply,result)) {
        if (!delivery.synced)await setDelivery(apply,attempt.id,{gradingId:result.gradingId,phase:'ready',synced:true,
          blockedBySource:inPanel&&panelSource(account,attempt.examId,result.sourceMatch)==='other',reason:'已找到这份答卷，请回原聊天批改。'})
        toast('还没有收到批改结果。')
      }
    } catch (e) { toast(formatError(e),true) }
    finally {setBusy(false)}
  }
  if(grade) return onManual ? null : <section className="review-bar graded"><strong><Check size={17}/>已批改 · {sum(grade.results.map(r=>r.score))} 分</strong>
    <button className="text-button" onClick={()=>go('results/'+attempt.id)}>查看评分明细</button>
    <button className="text-button" onClick={()=>go('wrongs')}>查看错题本</button></section>
  const canSync=connected && Boolean(attempt.chatSource?.cloud || delivery)
  const working=activity!==undefined || busy
  const uncertain=phase==='sending'&&!activity
  const status=uncertain?'发送结果待确认':phase==='failed'&&!activity ? '批改请求未完成' : phase==='sent' ? '已请求批改，等待回执' :
    phase==='ready' ? '答卷已同步' : working ? '正在同步答卷' : '已交卷，待批改'
  const source=inPanel ? panelSource(account,attempt.examId) : 'unknown'
  const blocked=source==='other' || delivery?.blockedBySource
  const readyToSend=inPanel && canMessage() && phase==='ready' && delivery?.synced && !blocked
  const reason=blocked ? '当前对话与试卷来源不同，请回到来源聊天。' : phase==='sent' ? '客户端已接受请求，收到评分后自动更新。'
    : uncertain?'请先查看原聊天或查询结果。系统不会重复发送批改请求。'
    : readyToSend ? '答卷已保存。点「发送到当前聊天」即可批改，无需重新交卷。'
    : activity?.text || delivery?.reason || (!working && phase && phase!=='graded' ? '操作可能已中断。请先查询结果，再决定是否重试。' : '')
  return <section className="review-bar" aria-label="批改进度">
    <div className="grow" role="status">
      <strong>{status}</strong>
      {reason && <p className="meta">{reason}
        {activity?.total && !blocked && <progress aria-label="手写图同步进度" max={activity.total} value={activity.done}/>}
      </p>}
      {!onManual && !canSync && directAi && <p className="meta">前往批改可用 AI 评分或导入结果。也可直接手动批改。</p>}
      {attempt.chatSource?.url && <SourceLabel attempt={attempt}/>}
    </div>
    <div className="actions wrap">
      {canSync && !activity && !blocked && phase!=='sending' && phase!=='sent' && (!delivery || phase!=='ready' || readyToSend) &&
        <button className={readyToSend?'btn primary small':'btn small'} disabled={working} onClick={send}><Send size={15}/>{delivery ? phase==='ready' ? '发送到当前聊天' : '重试批改' : '同步并请求批改'}</button>}
      {canSync && delivery && !working && <>
        {delivery.synced && <button className={inPanel?'btn small':'btn primary small'} onClick={()=>void copy(gradingRequest(attempt.id,delivery.gradingId)).then(()=>toast('已复制，请粘贴到原聊天。')).catch(e=>toast(formatError(e),true))}><Clipboard size={15}/>复制批改请求</button>}
        <button className="btn small" onClick={check}><RefreshCw size={15}/>查询结果</button>
      </>}
      {!onManual && directAi && <button className={canSync?'btn small':'btn primary small'} onClick={()=>go('results/'+attempt.id)}>前往批改</button>}
      <button className="btn small" disabled={grading} onClick={onManual ?? (()=>go('results/'+attempt.id+'?tab=manual'))}>手动批改</button>
    </div>
  </section>
}
