import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, Check, ChevronLeft, Clock3, Clipboard, Download, FileJson, FileText, Flag, Image, Printer, Send, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { account } from './storage'
import { id, partAnswered } from './model'
import { FocusButton, ReviewStatus, sendForReview, SourceLabel } from './review'
import { connected, inPanel } from './reviewProtocol'
import { type ImageHandle } from './ui'
import { useApp } from './context'
import { blankAnswer, correctionsFor, formatError, formatDate, gradeStatus, isAnswered, latestGrade, names, now, optionsFor, type Answer, type Attempt, type ImageRef, type Question, type State } from './model'
import { exportSubmission, submission, type Submission } from './export'
import { Badge, Editor, Empty, ImageGallery, Markdown, Modal, Notice, QuestionBody, type NewImage } from './ui'

const elapsed = (until: string, started: string) => Math.max(0, Date.parse(until) - Date.parse(started))
export function finishAttempt(attempt: Attempt, date = now(), practiceMs = 0) {
  const submittedAt = attempt.deadline && date > attempt.deadline ? attempt.deadline : date
  return { ...attempt, submittedAt, updatedAt: submittedAt,
    elapsedMs: attempt.mode === 'exam' ? elapsed(submittedAt, attempt.startedAt) : attempt.elapsedMs + practiceMs }
}
export function expireAttempts(state: State, outgoing: string[] = []) {
  const date = now()
  const attempts = state.attempts.map(a => {
    if (a.submittedAt || !a.deadline || a.deadline > date) return a
    const saved = finishAttempt(a,date)
    if (!connected || !a.reviewOnExpiry || !a.chatSource?.cloud) return saved
    outgoing.push(a.id)
    return { ...saved, delivery:{ gradingId:id(),phase:'pending' as const } }
  })
  return { ...state, attempts }
}
const clock = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds))
  return [Math.floor(total / 3600) || null, String(Math.floor(total / 60) % 60).padStart(2, '0'), String(total % 60).padStart(2, '0')].filter(n => n !== null).join(':')
}
const stripData = ({ dataUrl: _dataUrl, ...ref }: NewImage): ImageRef => ref

export function AttemptPage({ attempt }: { attempt: Attempt }) {
  const { state, apply, go, toast } = useApp()
  const questions = attempt.snapshot.exam.questions
  const [index, setIndex] = useState(Math.max(0, questions.findIndex(q => q.id === attempt.lastQuestionId)))
  const [confirm, setConfirm] = useState(false)
  const [slot,setSlot] = useState<HTMLElement|null>(null)
  const [collapsed,setCollapsed] = useState(false)
  const [syncReview,setSyncReview] = useState(connected && !!attempt.chatSource?.cloud && attempt.reviewOnExpiry!==false)
  useEffect(() => { setSlot(document.getElementById('exam-controls')) }, [attempt.submittedAt])
  useEffect(() => { if (attempt.submittedAt) { setConfirm(false); setClear(false) } },[attempt.submittedAt])
  useEffect(() => {
    const number = document.querySelector<HTMLElement>('.exam-tools .number[aria-current=true]')
    number?.scrollIntoView({block:'nearest', inline:'nearest'})
  },[index])
  const [clear, setClear] = useState(false)
  const [working, setWorking] = useState(false)
  const [failure, setFailure] = useState('')
  const [wall, setWall] = useState(Date.now)
  const [pending, setPending] = useState(0)
  const [overlay, setOverlay] = useState<Record<string, Answer>>({})
  const [draftImages, setDraftImages] = useState<Map<string, string>>(new Map())
  const ordering = useRef(new Map<string, number>())
  const overlayRef = useRef<Record<string, Answer>>({})
  const draftRef = useRef(attempt)
  draftRef.current = attempt
  const last = useRef(performance.now())
  const q = questions[index] ?? questions[0]
  const answer = overlay[q.id] ?? attempt.answers[q.id] ?? blankAnswer()
  const timed = Boolean(attempt.deadline)
  const remaining = attempt.deadline ? Math.max(0, Math.ceil((Date.parse(attempt.deadline) - wall) / 1000)) : 0
  const locked = Boolean(attempt.submittedAt || timed && !remaining)
  const graded = latestGrade(state, attempt.id)
  const result = graded?.results.find(r => r.questionId === q.id)
  const unanswered = questions.filter(question => !isAnswered(overlay[question.id] ?? attempt.answers[question.id])).length

  function delta() {
    const current = performance.now()
    const total = document.visibilityState === 'hidden' && current - last.current > 11000 ? 0 : Math.round(current - last.current)
    last.current = current
    return Math.max(0, total)
  }
  useEffect(() => {
    if (attempt.submittedAt) return
    last.current = performance.now()
    const update = () => {
      const spent = delta()
      void apply(state => {
        const current = state.attempts.find(a => a.id === attempt.id)
        if (!current || current.submittedAt) return state
        const next = current.deadline ? current : { ...current, elapsedMs: current.elapsedMs + spent }
        return next === current ? state : { ...state, attempts: state.attempts.map(a => a.id === current.id ? next : a) }
      }).catch(error => setFailure(formatError(error)))
    }
    const timer = window.setInterval(() => {
      if (timed) {
        if (Date.now() >= Date.parse(attempt.deadline!)) window.dispatchEvent(new Event('studyloop-flush'))
        setWall(Date.now())
      } else if (!document.hidden && performance.now() - last.current >= 10000) update()
    }, 1000)
    const visibility = () => { if (document.hidden) { if (!timed) update() } else { last.current = performance.now(); if (timed) setWall(Date.now()) } }
    document.addEventListener('visibilitychange', visibility)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visibility); if (!timed && !draftRef.current.submittedAt) update() }
  }, [attempt.id, attempt.submittedAt, attempt.deadline, timed, apply])

  async function mutate(questionId: string, change: (a: Answer) => Answer, images: NewImage[] = [], editedAt=Date.now()) {
    if (locked) throw new Error('答卷已锁定。')
    const previous = overlayRef.current[questionId] ?? draftRef.current.answers[questionId] ?? blankAnswer()
    const count = (ordering.current.get(questionId) ?? 0) + 1
    ordering.current.set(questionId, count)
    overlayRef.current = { ...overlayRef.current, [questionId]: change(previous) }
    setOverlay(overlayRef.current)
    if (images.length) setDraftImages(map => new Map([...map, ...images.map(img => [img.id, img.dataUrl] as const)]))
    setPending(value => value + 1)
    setFailure('')
    const stamp = new Date(editedAt).toISOString()
    const spent = delta()
    try {
      await apply(draft => ({ ...draft, attempts: draft.attempts.map(a => {
        if (a.id !== attempt.id) return a
        if (a.submittedAt || a.deadline && stamp >= a.deadline) throw new Error('答卷已交卷或考试计时结束。')
        const answer = change(a.answers[questionId] ?? blankAnswer())
        if (answer.images.length > 30 || Object.values(answer.parts).some(part => part.images.length > 30)) throw new Error('每个作答区域最多上传 30 张图片。')
        return { ...a, updatedAt: stamp, lastQuestionId: questionId, elapsedMs: a.mode === 'exam' ? elapsed(stamp, a.startedAt) : a.elapsedMs + spent,
          answers: { ...a.answers, [questionId]: answer } }
      }) }), images.map(({ id, dataUrl }) => ({ id, dataUrl })))
    } catch (error) { setFailure(formatError(error)); throw error }
    finally {
      if (ordering.current.get(questionId) === count) {
        const next = { ...overlayRef.current }; delete next[questionId]
        overlayRef.current = next; setOverlay(next)
      }
      if (images.length) setDraftImages(map => { const next = new Map(map); for (const img of images) next.delete(img.id); return next })
      setPending(value => value - 1)
    }
  }

  function changeAnswer(change: (a: Answer) => Answer) { void mutate(q.id, change).catch(() => undefined) }
  function select(question: Question, option: string) {
    void mutate(question.id, a => ({ ...a, selected: question.type === 'multiple'
      ? a.selected.includes(option) ? a.selected.filter(id => id !== option) : [...a.selected, option].sort() : [option] })).catch(() => undefined)
  }
  function navigate(target: number) {
    window.dispatchEvent(new Event('studyloop-flush'))
    setCollapsed(false)
    setIndex(target)
    const next = questions[target]
    if (!locked && next) void mutate(next.id, a => a).catch(() => undefined)
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing || e.keyCode === 229 || (e.target as Element)?.closest('input,textarea,select,[contenteditable],dialog')) return
      const option = e.key.toUpperCase()
      if (!locked && optionsFor(q).some(x => x.id === option)) { e.preventDefault(); select(q, option) }
      if (e.key === 'ArrowLeft' && index > 0) { e.preventDefault(); navigate(index - 1) }
      if (e.key === 'ArrowRight' && index < questions.length - 1) { e.preventDefault(); navigate(index + 1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function finish() {
    setWorking(true)
    try {
      const stamp = now()
      const spent = delta()
      const delivery = syncReview ? { gradingId:id(), phase:'pending' as const } : undefined
      const next = await apply(draft => ({ ...draft, attempts: draft.attempts.map(a =>
        a.id === attempt.id && !a.submittedAt ? { ...finishAttempt(a,stamp,spent), delivery } : a) }))
      setConfirm(false)
      const saved = next.attempts.find(a => a.id === attempt.id)!
      if (delivery && saved.delivery?.gradingId === delivery.gradingId) {
        void sendForReview(saved,apply,'confirm').catch(e=>toast(formatError(e),true))
      } else toast('已交卷。可以导出答卷或手动批改。')
      if (!inPanel && document.fullscreenElement) void document.exitFullscreen().catch(()=>undefined)
    } catch (error) { setFailure(formatError(error)) }
    finally { setWorking(false) }
  }

  const busy = (delta:number) => setPending(n=>Math.max(0,n+delta))
  const missingParts = questions.reduce((total, item) => total + item.parts.filter(p =>
    !partAnswered(overlay[item.id] ?? attempt.answers[item.id],p.id)).length,0)
  const answeredParts = q.parts.filter(p=>partAnswered(answer,p.id)).length
  const hasParts = q.parts.length > 0
  const total = hasParts ? q.parts.length : questions.length
  const done = hasParts ? answeredParts : questions.length-unanswered
  const controls = <div className="actions exam-controls">
    {timed && !locked && <Badge tone={remaining < 60 ? 'rose' : ''}><Clock3 size={16}/>{clock(remaining)}</Badge>}
    <FocusButton/>
    {!attempt.submittedAt && <button type="button" className="btn primary submit-answer" disabled={locked}
      onClick={()=>{window.dispatchEvent(new Event('studyloop-flush'));setConfirm(true)}}><Send size={15}/>交卷</button>}
  </div>
  function area(partId?:string) {
    const label = partId ? '小问 ' + partId : ''
    const written = partId ? answer.parts[partId] ?? { text:'',images:[] } : answer
    const patch = (a:Answer,fields:Partial<Pick<Answer,'text'|'images'>>):Answer => partId
      ? { ...a,parts:{ ...a.parts,[partId]:{ ...(a.parts[partId] ?? {text:'',images:[]}),...fields } } }
      : { ...a,...fields }
    return <AnswerArea key={q.id + '/' + label} text={written.text} label={label} locked={locked}
      draftKey={[account,attempt.id,q.id,partId].join('/')} onBusy={busy}
      deadline={attempt.deadline}
      onText={(text,editedAt)=>mutate(q.id,a=>patch(a,{text}),[],editedAt)}
      images={written.images} draft={draftImages}
      add={images=>mutate(q.id,a=>patch(a,{images:[...(partId ? a.parts[partId]?.images ?? [] : a.images),...images.map(stripData)]}),images)}
      change={images=>changeAnswer(a=>patch(a,{images}))}/>
  }
  return <>
    {attempt.submittedAt && <AnswerExport attempt={attempt}/>}
    <section className={'exam-sheet' + (attempt.submittedAt ? ' submitted' : '')} aria-label="试卷作答">
      <div className="exam-heading">
        <div className="exam-info">
          <button className="text-button back" onClick={()=>go(attempt.submittedAt ? 'results' : inPanel ? 'panel' : 'library/'+attempt.snapshot.subject.id)}>
            <ChevronLeft size={15}/>{attempt.submittedAt ? '返回成绩与批改' : '返回题库'}
          </button>
          <span className="meta">{attempt.mode==='exam'?'考试模式':'练习模式'}{attempt.snapshot.exam.demo?' · 示例题':''}</span>
          <h1 title={attempt.snapshot.exam.title}>{attempt.snapshot.exam.title}</h1>
        </div>
        {!attempt.submittedAt && slot ? createPortal(controls,slot) : controls}
        <div className="exam-progress">
          <div>{hasParts?'本题小问':'全卷进度'}<strong>{done} / {total}</strong></div>
          <progress value={done} max={total} aria-label={hasParts?'本题作答进度':'答题进度'}/>
        </div>
      </div>
      {failure && <div className="sync-issue"><Notice message={failure} kind="error"/>
        {!locked && <button className="text-button" onClick={()=>{setFailure('');window.dispatchEvent(new Event('studyloop-flush'))}}>重试保存</button>}</div>}
      <div className="exam-tools">
        <nav className="number-grid" aria-label="答题卡">{questions.map((question,n)=>{
          const a=overlay[question.id] ?? attempt.answers[question.id]
          const score=graded?.results.find(r=>r.questionId===question.id)
          const fixed=correctionsFor(state,attempt.id,question.id).some(c=>['已订正','待复习','已掌握'].includes(c.state))
          const partial = question.parts.length > 0 && isAnswered(a) && !question.parts.every(p=>partAnswered(a,p.id))
          const label=fixed?'已订正':score?score.score<question.points?'回答错误':'已批改':a?.marked?'标记待检查':partial?'部分作答':isAnswered(a)?'已作答':'未作答'
          return <button key={question.id} title={label} aria-label={'第 '+(n+1)+' 题，'+label} aria-current={index===n?'true':undefined}
            className={'number '+(fixed?'fixed':score?score.score<question.points?'wrong':'scored':a?.marked?'flagged':partial?'partial':isAnswered(a)?'answered':'')}
            onClick={()=>navigate(n)}>{n+1}</button>
        })}</nav>
        <div className="exam-actions">
          {!locked && <>
            <button className={'quiet-tool '+(answer.marked?'marked':'')} aria-label={answer.marked?'已标记':'标记待检查'} aria-pressed={answer.marked} title="标记待检查" onClick={()=>changeAnswer(a=>({...a,marked:!a.marked}))}>
              <Flag size={16}/><span>{answer.marked?'已标记':'标记待检查'}</span></button>
            <button className="quiet-tool" aria-label="清空答案" title="清空本题答案" disabled={!isAnswered(answer) && !pending} onClick={()=>setClear(true)}><X size={16}/><span>清空答案</span></button>
          </>}
          {result && <Badge tone={result.score===q.points?'teal':'rose'}>{gradeStatus(q,result.score,answer)} · {result.score}/{q.points}</Badge>}
        </div>
      </div>
      <div className={'exam-spread'+(collapsed?' folded':'')} id="active-question" key={q.id}>
        <section className="exam-pane question-pane">
          <header><div><strong>{hasParts?'公共材料':'题目'}</strong><span>第 {index+1} / {questions.length} 题</span></div>
            <button className="text-button fold" aria-expanded={!collapsed} aria-controls="material-scroll" onClick={()=>setCollapsed(!collapsed)}>{collapsed?'展开材料':'收起材料'}</button>
            <span>{q.points} 分</span></header>
          <div id="material-scroll" className="pane-scroll" role="region" aria-label="题干与材料" tabIndex={0}>
            <div className="question-kicker">{names[q.type]}题{q.tags.length?' · '+q.tags.slice(0,3).join(' / '):''}</div>
            <QuestionBody q={q}/>
            {q.source && <p className="meta material-source">来源　{q.source}</p>}
          </div>
        </section>
        <section className="exam-pane answer-pane">
          <header><div><strong>{hasParts?'分步作答':'我的作答'}</strong><span>{hasParts?q.parts.length+' 个小问':names[q.type]}</span></div>
            <span>{hasParts?'独立计分':locked?'原答卷':'第 '+(index+1)+' 题'}</span></header>
          <div className="pane-scroll" role="region" aria-label="作答区" tabIndex={0}>
            {optionsFor(q).length>0 ? <div className="choice-list" aria-label="题目选项">
              {optionsFor(q).map(option=><button key={option.id} type="button" aria-pressed={answer.selected.includes(option.id)}
                className={'choice '+(answer.selected.includes(option.id)?'chosen':'')} onClick={()=>select(q,option.id)} disabled={locked}>
                <span className="letter">{option.id}</span><Markdown text={option.text}/>{answer.selected.includes(option.id)&&<Check size={18} className="choice-check"/>}
              </button>)}
            </div> : hasParts ? <>
              {(answer.text || answer.images.length>0) && <details className="legacy-answer"><summary>旧版整题答案（已保留）</summary>
                <Markdown text={answer.text}/><ImageGallery label="旧版手写图" images={answer.images}/></details>}
              {q.parts.map(part=>{
                const score=result?.parts.find(p=>p.id===part.id)
                const filled=partAnswered(answer,part.id)
                return <section className="sub-question" key={part.id} aria-label={'小问 '+part.id}>
                  <div className="part-title"><strong>({part.id})</strong><span className={filled?'complete':''}>{filled?'已作答':'未作答'}</span>
                    <span>{score ? score.score+' / ' : ''}{part.points} 分</span></div>
                  <Markdown text={part.prompt}/>
                  {area(part.id)}
                  {score?.feedback && <div className="part-feedback"><strong>批改意见</strong><Markdown text={score.feedback}/></div>}
                </section>
              })}
            </> : area()}
            {result && <div className="actions end"><button className="btn" onClick={()=>go('review/'+attempt.id+'/'+q.id)}>{correctionsFor(state,attempt.id,q.id).length?'查看订正':'查看批改与订正'}</button></div>}
          </div>
        </section>
      </div>
      <div className="exam-foot">
        <SourceLabel attempt={attempt}/>
        <small className="save-indicator">{failure?'请检查保存状态':pending?'保存中…':attempt.submittedAt?'原答卷已保存':'已自动保存'}</small>
        <div className="actions">
          <button className="btn" disabled={index===0} onClick={()=>navigate(index-1)}>上一题</button>
          <button className="btn primary" disabled={index===questions.length-1} onClick={()=>navigate(index+1)}>下一题</button>
        </div>
      </div>
      {attempt.submittedAt && <p className="meta">{formatDate(attempt.submittedAt)} 交卷 · 用时 {clock(attempt.elapsedMs/1000)} · 答卷 ID {attempt.id}</p>}
    </section>
    {confirm && <Modal title="确认交卷" close={()=>setConfirm(false)}><div className="flow">
      <p>{unanswered ? '还有 '+unanswered+' 题未作答。' : missingParts?'已作答所有大题。':'全部题目已作答。'}{missingParts>0 && '共 '+missingParts+' 个小问未作答。'}交卷后原答案将锁定。</p>
      {connected && attempt.chatSource?.cloud && <label className="sync-consent"><input type="checkbox" checked={syncReview} onChange={e=>setSyncReview(e.target.checked)}/>
        <span>{inPanel?'交卷后发送到当前聊天批改':'同步到私人题库并生成批改请求'}<small>将交卷内容与手写图副本保存到原站。{inPanel?'请确认这里是原聊天。若客户端未提供会话标识，只发送批改所需的编号，原聊天验证通过后才能取卷。':'交卷后复制请求，发回原聊天即可。'}</small></span>
      </label>}
      <Notice message={failure} kind="error"/>
      <div className="actions end"><button className="btn" onClick={()=>setConfirm(false)}>继续作答</button>
        <button className="btn primary" onClick={()=>void finish()} disabled={working||pending>0||locked||Boolean(failure)}>确认交卷</button></div>
    </div></Modal>}
    {clear && <Modal title="清空本题答案" close={()=>setClear(false)}><div className="flow"><p>将清空本题的选项、文字及各小问的图片，包括旧版整题答案。</p><div className="actions end"><button className="btn" onClick={()=>setClear(false)}>取消</button><button className="btn danger" disabled={pending>0} onClick={()=>{ changeAnswer(a=>({...blankAnswer(),marked:a.marked}));setClear(false) }}>确认清空</button></div></div></Modal>}
  </>
}

function AnswerArea({text,label,locked,onText,images,draft,add,change,draftKey,onBusy,deadline}:{
  text:string; label:string; locked:boolean; onText:(text:string,editedAt:number)=>Promise<void>; images:ImageRef[]; deadline?:string
  draft:Map<string,string>; add:(images:NewImage[])=>Promise<void>; change:(images:ImageRef[])=>void
  draftKey:string; onBusy:(delta:number)=>void
}) {
  const receiver=useRef<ImageHandle>(null)
  return <>
    {locked ? <div className="answer-read"><Markdown text={text || (images.length?'见手写图片。':'未作答。')}/></div>
      : <Editor label={label ? label+' 答案' : '我的答案'} value={text} change={onText} deadline={deadline}
        draftKey={draftKey} onBusy={onBusy} onFiles={files=>void receiver.current?.ingest(files)}
        help="写下答案或推导过程，也可粘贴截图。"/>}
    <ImageGallery receiver={receiver} onBusy={onBusy} label={label ? label+' 图片':'手写图片'} images={images} draft={draft}
      add={locked?undefined:add} change={locked?undefined:change}/>
  </>
}

export function AnswerExport({ attempt, onResults=false }: { attempt: Attempt; onResults?:boolean }) {
  const { go, toast } = useApp()
  const [busy, setBusy] = useState(false)
  const run = async (type: 'copy' | 'json' | 'md' | 'zip') => {
    setBusy(true)
    try {
      const hasPictures = await exportSubmission(attempt, type)
      toast(type === 'copy' ? hasPictures ? '已复制文字。请同时上传 PDF 或 ZIP，批改才能看到题图和手写图。' : '已复制答卷和批改提示词。' : '已生成下载文件。')
    } catch (error) { toast(formatError(error), true) }
    finally { setBusy(false) }
  }
  const compact = onResults || Boolean(attempt.delivery)
  const actions = <div className="actions wrap">
      <button className={compact ? 'btn small' : 'btn primary small'} disabled={busy} onClick={() => void run('copy')}><Clipboard size={16} />复制答卷与批改提示词</button>
      <button className="btn small" disabled={busy} onClick={() => void run('md')}><FileText size={16} />Markdown</button>
      <button className="btn small" disabled={busy} onClick={() => void run('json')}><FileJson size={16} />JSON</button>
      <button className="btn small" disabled={busy} onClick={() => go('print/' + attempt.id)}><Printer size={16} />PDF</button>
      <button className="btn small" disabled={busy} onClick={() => void run('zip')}><Download size={16} />ZIP</button>
      {!onResults && <button className="btn small" onClick={() => go('results/' + attempt.id + '?tab=import')}>导入批改</button>}
    </div>
  const hint = <p className="meta">需要离线批改时，将 PDF 或 ZIP 发回原对话。</p>
  return <>{!onResults && <ReviewStatus attempt={attempt}/>}
    {compact ? <details className="export-details"><summary>导出答卷{!onResults && '与导入批改'}</summary>
      <div className="toolbar wrap">{hint}{actions}</div>
    </details> : <section className="card export-strip"><div><h2>导出答卷</h2>{hint}</div>{actions}</section>}
  </>
}

export function PrintPage({ attempt }: { attempt: Attempt }) {
  const { go } = useApp()
  const [doc, setDoc] = useState<Submission>()
  const [failure, setFailure] = useState('')
  useEffect(() => { void submission(attempt).then(setDoc).catch(e => setFailure(formatError(e))) }, [attempt])
  if (failure) return <Notice message={failure} kind="error" />
  if (!doc) return <Empty icon={<Image size={20} />} title="正在生成答卷预览" />
  const set = doc.set
  return <div className="print-page flow">
    <div className="toolbar no-print"><button className="btn" onClick={() => go('attempt/' + attempt.id)}><ArrowLeft size={16} />返回答卷</button>
      <div className="actions"><small className="muted">在打印窗口选择「另存为 PDF」。</small><button className="btn primary" onClick={() => window.print()}><Printer size={16} />打印 / 保存 PDF</button></div></div>
    <article className="card print-document flow">
      <header><h1>{set.exam.title}</h1><p>{set.subject.name} / {set.chapter.name} / {set.section.name}</p>
        <p>科目 ID {doc.subjectId} · 试卷 ID {doc.examId} · 答卷 ID {doc.attemptId}</p>
        <p>满分 {doc.maxScore} · 未作答 {doc.answers.filter(a => a.unanswered).length} 题 · 答题用时 {clock(doc.elapsedMs / 1000)}</p>
        <p>开始 {formatDate(doc.startedAt)} · {doc.submittedAt ? '交卷 ' + formatDate(doc.submittedAt) : '未交卷'}</p>
      </header>
      {set.exam.questions.map((q, i) => {
        const a = doc.answers[i]
        const renderImages = (images: typeof a.images) => images.map(img => <figure className="printed-image" key={img.id}><div style={{ transform: `rotate(${img.rotation}deg)` }}><img alt={img.name} src={img.dataUrl} /></div><figcaption>{img.name} · {img.id}</figcaption></figure>)
        return <section className="print-question flow" key={q.id}>
          <h2>{i + 1}. {names[q.type]} · {q.points} 分 · ID {q.id}</h2>
          <p className="meta">知识点 {q.tags.join('、') || '—'} · 难度 {q.difficulty} · 来源 {q.source || '—'}</p>
          <QuestionBody q={q} />
          {optionsFor(q).map(o => <div className="inline-md" key={o.id}>{o.id}. <Markdown text={o.text} /></div>)}
          <strong>我的答案{a.unanswered ? '（未作答）' : ''}{a.selected.length ? ' · ' + a.selected.join('、') : ''}</strong><Markdown text={a.text} />
          {renderImages(a.images)}
          {q.parts.map((part, j) => <div className="part flow" key={part.id}><strong>小问 {part.id} · {part.points} 分</strong>
            <Markdown text={part.prompt} /><Markdown text={a.parts[j].text || (a.parts[j].images.length ? '见本小问图片。' : a.images.length ? '见整题图片。' : '未作答。')} />{renderImages(a.parts[j].images)}
            {part.answer && <Markdown text={'**小问参考答案**　' + part.answer} />}
            {part.rubric && <Markdown text={'**小问评分标准**　' + part.rubric} />}</div>)}
          {q.answer && <Markdown text={'**参考答案**　' + q.answer} />}
          {q.rubric && <Markdown text={'**评分标准**　' + q.rubric} />}
        </section>
      })}
      <section className="flow"><h2>AI 批改提示词</h2><pre className="print-prompt">{doc.gradingPrompt}</pre></section>
    </article>
  </div>
}
