import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Clipboard, FileCheck2, FileJson, History, Pencil, RotateCcw, Sparkles, Upload } from 'lucide-react'
import { useApp } from './context'
import { checkGrade, correctionsFor, formatDate, formatError, gradeSchema, gradeStatus, id, isAnswered, maxScore, names, now, optionsFor, parseInput, sum, type Attempt, type Correction, type Grade, type Question } from './model'
import { Badge, Editor, Empty, ImageGallery, Markdown, Modal, Notice, QuestionBody, type NewImage } from './ui'
import { copy, stringify } from './export'
import {Cover} from './design/Shelf'
import {bindingTone} from './studio/Volumes'
import { AnswerExport } from './attempt'
import { ReviewStatus } from './review'
import { directAi } from './reviewProtocol'
import { AiSetup } from './settings'
import { gradeAttemptWithAi, reviewCorrectionWithAi, useAiConfig } from './ai'
import { partScoreable, reviewStates } from './model'
import { InkPad } from './inkPad'
import { InkToolbar, useInkTools } from './inkTools'
import { useReviewDraft } from './reviewDraft'
import { type ImageHandle } from './ui'

function gradeTemplate(attempt: Attempt): Grade {
  return gradeSchema.parse({
    type: 'GradingResult', schemaVersion: 1, subjectId: attempt.snapshot.subject.id, examId: attempt.examId, attemptId: attempt.id,
    gradingId: id(), results: attempt.snapshot.exam.questions.map(q => ({
      questionId: q.id, score: 0, parts: q.parts.map(p => ({ id: p.id, score: 0 })),
    })),
  })
}

type ResultFilters = {subject:string;status:string;anchor:string}
export function ResultsPage({ attemptId, tab, chosenGrade, filters, update, drafts }: {
  drafts:Map<string,string>
  attemptId?: string; tab: string; chosenGrade?:string; filters: ResultFilters; update:(next:ResultFilters)=>void
}) {
  const { state, go } = useApp()
  const {subject,status,anchor}=filters
  const filterSubject=(value:string)=>update({subject:value,status,anchor:''})
  const filterStatus=(value:string)=>update({subject,status:value,anchor:''})
  const position=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    if(!attemptId && anchor) {
      const frame=requestAnimationFrame(()=>{
        position.current?.focus({preventScroll:true})
        position.current?.scrollIntoView({block:'center'})
      })
      return ()=>cancelAnimationFrame(frame)
    }
  },[attemptId, anchor])
  const entries = [...state.attempts].reverse().filter(a => (!subject || a.snapshot.subject.id === subject)
    && (!status || (status === 'draft' ? !a.submittedAt : status === 'waiting' ? a.submittedAt && !state.grades.some(g => g.attemptId === a.id) : state.grades.some(g => g.attemptId === a.id))))
  const subjectAttempts=state.attempts.filter(a=>!subject||a.snapshot.subject.id===subject)
  const graded=new Set(state.grades.map(g=>g.attemptId))
  const waiting=subjectAttempts.filter(a=>a.submittedAt&&!graded.has(a.id)).length
  const ongoing=subjectAttempts.filter(a=>!a.submittedAt).length
  const current = state.attempts.find(a => a.id === attemptId)
  if (current?.submittedAt) return <AttemptResults drafts={drafts} key={current.id} attempt={current} initial={tab} chosenGrade={chosenGrade}/>
  return <>
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　ASSESSMENT</span><h1>成绩与批改</h1><p>按答卷查看分数、批改版本和订正记录。</p></div>
      <div className="result-counts" role="group" aria-label="按答卷状态筛选">
        {([['draft','作答中',ongoing],['waiting','待批改',waiting],['graded','已批改',subjectAttempts.length-ongoing-waiting]] as const).map(([key,name,n])=>
          <button key={key} type="button" aria-pressed={key===status} onClick={()=>filterStatus(key===status?'':key)}><strong>{n}</strong>{name}</button>)}
      </div>
    </div>
    <section className="card flow">
      <div className="toolbar wrap"><h2>答卷记录</h2><div className="actions">
        <select aria-label="筛选科目" value={subject} onChange={e => filterSubject(e.target.value)}><option value="">全部科目</option>{state.subjects.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}</select>
        <select aria-label="筛选答卷状态" value={status} onChange={e => filterStatus(e.target.value)}><option value="">全部状态</option><option value="draft">作答中</option><option value="waiting">待批改</option><option value="graded">已批改</option></select>
      </div></div>
      {!entries.length && <Empty icon={<FileCheck2 size={23} />} title="没有符合条件的答卷" text={subject || status ? '尝试调整筛选条件。' : '从题库开始答题，交卷后可在这里评分或导入批改。'}>
        {subject || status ? <button className="btn" onClick={()=>update({subject:'',status:'',anchor:''})}>重置筛选</button>
          : <button className="btn" onClick={()=>go('library')}>打开题库</button>}
      </Empty>}
      <div className="paper-list">{entries.map(a => {
        const grades = state.grades.filter(g => g.attemptId === a.id)
        const last = grades.at(-1)
        return <div className="paper-row" data-cloth={bindingTone(a.snapshot.subject,0)} key={a.id}>
          <Cover subject={a.snapshot.subject.id}/><div className="paper-description"><strong>{a.snapshot.exam.title}</strong>
            <div className="meta">{a.snapshot.subject.name} / {a.snapshot.section.name} · {formatDate(a.submittedAt ?? a.updatedAt)}</div>
            {grades.length>1&&<small className="result-edition">{grades.length} 个批改版本</small>}
            {a.snapshot.exam.demo && <Badge tone="teal">示例题</Badge>}</div>
          <Badge tone={last ? 'teal' : ''}>{last ? `${sum(last.results.map(r => r.score))}/${maxScore(a.snapshot)} 分` : a.submittedAt ? '待批改' : '作答中'}</Badge>
          <button ref={a.id===anchor?position:null} className="btn small" onClick={() => {
            update({subject,status,anchor:a.id})
            go((a.submittedAt ? 'results/' : 'attempt/') + a.id)
          }}>{a.submittedAt ? graded.has(a.id) ? '查看成绩' : '前往批改' : '继续作答'}<ChevronRight size={15} /></button>
        </div>
      })}</div>
    </section>
  </>
}

function AttemptResults({ attempt, initial, chosenGrade, drafts }: { attempt: Attempt; initial: string; chosenGrade?:string; drafts:Map<string,string> }) {
  const { state, apply, go, toast } = useApp()
  const grades = state.grades.filter(g => g.attemptId === attempt.id)
  const [selected, setSelected] = useState(chosenGrade ?? '')
  const grade = grades.find(g => g.gradingId === selected) ?? grades.at(-1)
  const [tab, setTab] = useState(initial === 'manual' ? 'results' : initial || (grade ? 'results' : 'import'))
  const [value, editValue] = useState(()=>drafts.get(attempt.id)??'')
  function setValue(text:string) {
    if(text)drafts.set(attempt.id,text)
    else drafts.delete(attempt.id)
    editValue(text)
  }
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<ReturnType<typeof checkGrade>>()
  const [manual, setManual] = useState(initial === 'manual')
  const [busy, setBusy] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiStep, setAiStep] = useState('')
  const ai = useAiConfig()
  const missed = grade && attempt.snapshot.exam.questions.filter(q => grade.results.some(r => r.questionId === q.id && r.score < q.points))
  const firstMiss = missed?.find(q => !correctionsFor(state,attempt.id,q.id).length) ?? missed?.[0]
  const totalImages = attempt.snapshot.exam.questions.reduce((n, q) => {
    const a=attempt.answers[q.id]
    return n + q.media.length + (a?.images.length??0) + q.parts.reduce((count,p)=>count+(a?.parts[p.id]?.images.length??0),0)
  },0)
  useEffect(() => {
    if (grade && !initial && !manual && !value && !selected) setTab('results')
  },[grade?.gradingId, initial])
  async function runAiGrade() {
    if (!ai.hasKey || aiBusy || busy) return
    if (value.trim() && !window.confirm('批改成功后将清空尚未导入的批改结果，继续吗？')) return
    setAiBusy(true); setError(''); setAiStep('正在准备答卷…')
    try {
      const res = await gradeAttemptWithAi(attempt, state, setAiStep)
      await install(res.grade)
    } catch (e) { setError(formatError(e)) }
    finally { setAiBusy(false); setAiStep('') }
  }
  function validate(e: FormEvent) {
    e.preventDefault()
    try {
      const checked = checkGrade(state, parseInput(value))
      if (checked.attempt.id !== attempt.id) throw Error('批改中的答卷 ID 与当前页面不匹配。')
      setPreview(checked); setError('')
    }
    catch (e) { setPreview(undefined); setError(formatError(e)) }
  }
  async function install(result: Grade) {
    if (busy) return
    setBusy(true)
    try {
      await apply(draft => {
        if (result.attemptId !== attempt.id) throw Error('批改中的答卷 ID 与当前页面不匹配。')
        const checked = checkGrade(draft, result)
        return { ...draft, grades: [...draft.grades, { ...checked.grade, importedAt: now() }] }
      })
      setSelected(result.gradingId); setPreview(undefined); setError(''); setManual(false); setTab('results')
      if(!manual)setValue('')
      toast('已保存批改版本，成绩和错题本已更新。')
    } catch (e) { setError(formatError(e)) }
    finally { setBusy(false) }
  }
  return <>
    <div className="page-title"><div><button className="text-button back" onClick={() => go('results')}><ArrowLeft size={16} />全部答卷</button><h1>{attempt.snapshot.exam.title}</h1><p>{attempt.snapshot.subject.name} / {attempt.snapshot.section.name} · {formatDate(attempt.submittedAt!)} 交卷</p></div>
      <button className="btn" onClick={() => go('attempt/' + attempt.id + '?from=results')}>查看原答卷<ChevronRight size={16} /></button></div>
    <ReviewStatus attempt={attempt} grading={aiBusy || busy} onManual={()=>{setError('');setManual(true)}}/>
    <section className="card flow">
      <div className="tabs" inert={aiBusy || busy}>
        <button className={tab === 'results' ? 'active' : ''} onClick={() => setTab('results')}><FileCheck2 size={17} />评分明细</button>
        <button className={tab === 'import' ? 'active' : ''} onClick={() => setTab('import')}><Upload size={17} />导入批改</button>
      </div>
      {directAi && <div className="part toolbar wrap" aria-label="AI 智能批改">
        <div>
          <strong>AI 智能批改（{totalImages ? ai.config.vlmModel : ai.config.llmModel}）</strong>
          <p className="meta" role="status">{aiBusy ? aiStep : '发送题目、答案、评分标准和答卷编号' + (totalImages ? '，含 ' + totalImages + ' 张题图或作答图（VLM）' : '（纯文本）') + '。成功后自动保存新批改版本。'}</p>
        </div>
        <div className="actions wrap">
          {!aiBusy && <AiSetup />}
          <button type="button" className={grade || !ai.hasKey ? 'btn' : 'btn primary'} disabled={busy || aiBusy || !ai.hasKey} onClick={() => void runAiGrade()}><Sparkles size={15} />{aiBusy ? 'AI 批改中…' : grade ? 'AI 重新批改' : 'AI 一键批改'}</button>
        </div>
      </div>}
      {!manual && <Notice message={error} kind="error" />}
      {tab === 'import' ? <form className="flow" inert={aiBusy || busy} onSubmit={validate}>
        <div className="toolbar wrap"><p className="muted">将 ChatGPT 返回的 GradingResult JSON 粘贴到这里。</p>
          <div className="actions wrap">
            <label className="btn file-button"><Upload size={15} />上传 JSON<input accept=".json,.txt" type="file" onChange={e => {
              const file = e.target.files?.[0]
              if (file) void file.text().then(text => { setValue(text); setPreview(undefined); setError('') }).catch(e => setError(formatError(e)))
              e.target.value = ''
            }} /></label>
            <button type="button" className="btn" onClick={() => void copy(stringify(gradeTemplate(attempt))).then(() => toast('已复制带有本答卷 ID 的评分模板。')).catch(e => setError(formatError(e)))}><Clipboard size={15} />复制本卷评分模板</button>
          </div>
        </div>
        <label className="field">批改结果 JSON<textarea className="code-input" rows={11} required aria-label="批改结果 JSON" value={value} onChange={e => { setValue(e.target.value); setPreview(undefined); setError('') }} placeholder="粘贴带有题目得分、小问得分和解析的 JSON…" /></label>
        {value.trim() && <small className="meta">此文本暂存在当前页面会话，刷新后清除。确认保存后才计入成绩。</small>}
        <div className="actions"><button className="btn primary"><FileJson size={16} />校验批改结果</button></div>
        {preview && <div className="part flow"><div className="toolbar"><strong>校验通过 · {preview.total} / {preview.max} 分</strong><button className="btn primary" type="button" disabled={busy} onClick={() => void install(preview.grade)}>确认保存批改</button></div>
          <div className="table-wrap"><table><thead><tr><th>题目 ID</th><th>得分</th><th>状态</th><th>扣分原因</th></tr></thead><tbody>{preview.grade.results.map(r => {
            const q = attempt.snapshot.exam.questions.find(q => q.id === r.questionId)!
            return <tr key={r.questionId}><td>{r.questionId}</td><td>{r.score}/{q.points}</td><td>{gradeStatus(q, r.score, attempt.answers[q.id])}</td><td><Markdown text={r.deductions || '—'} /></td></tr>
          })}</tbody></table></div>
        </div>}
      </form> : grade ? <>
        <div className="score-banner"><div><small>试卷成绩</small><div className="big-score">{sum(grade.results.map(result => result.score))}<span> / {maxScore(attempt.snapshot)} 分</span></div></div>
          <div className="actions wrap" inert={aiBusy || busy}>
            {firstMiss && <button className="btn primary" onClick={() => go(`review/${attempt.id}/${firstMiss.id}?grading=${grade.gradingId}&scope=wrong`)}>订正失分题</button>}
            <label className="actions" title="批改版本"><History size={16} /><select aria-label="批改版本" value={grade.gradingId} onChange={e => setSelected(e.target.value)}>{[...grades].reverse().map((g, i) => <option value={g.gradingId} key={g.gradingId}>版本 {grades.length - i} · {g.gradedBy} · {formatDate(g.importedAt)}</option>)}</select></label>
            <button className="btn" onClick={() => { setError(''); setManual(true) }}><Pencil size={16} />调整分数</button>
            <button className="text-button" onClick={()=>go('wrongs')}>查看错题本</button>
          </div>
        </div>
        <p className="meta">本次失分 {missed?.length} 题。{firstMiss ? '可逐题订正，也可从订正页重新练习单题。' : '本卷已全部得分。'}</p>
        {grade.advice && <div className="part grade-advice"><strong>学习建议</strong><Markdown text={grade.advice} /></div>}
        <div className="table-wrap"><table><thead><tr><th>题目</th><th>得分</th><th>批改状态</th><th>知识点</th><th /></tr></thead><tbody>
          {attempt.snapshot.exam.questions.map((q, i) => {
            const r = grade.results.find(r => r.questionId === q.id)!
            return <tr key={q.id}><td>第 {i + 1} 题 · {names[q.type]}</td><td>{r.score}/{q.points}</td><td><Badge tone={r.score === q.points ? 'teal' : 'rose'}>{gradeStatus(q, r.score, attempt.answers[q.id])}</Badge></td>
              <td>{[...new Set([...q.tags, ...r.weakTags])].join('、') || '—'}</td><td><button className="btn small" onClick={() => go(`review/${attempt.id}/${q.id}?grading=${grade.gradingId}`)}>批改与订正<ChevronRight size={14} /></button></td></tr>
          })}
        </tbody></table></div>
      </> : <Empty title="这份答卷还未批改" icon={<FileCheck2 size={23} />}><div className="actions"><button className="btn primary" onClick={() => setTab('import')}>导入批改</button><button className="btn" onClick={() => setManual(true)}>手动评分</button></div></Empty>}
    </section>
    <AnswerExport attempt={attempt} onResults/>
    {manual && <ManualGrade attempt={attempt} previous={grade} onSave={install} close={() => setManual(false)} error={error} busy={busy} />}
  </>
}

function ManualGrade({ attempt, previous, onSave, close, error, busy }: { attempt: Attempt; previous?: Grade; onSave: (grade: Grade) => void; close: () => void; error: string; busy: boolean }) {
  const [draft, setDraft] = useState<Grade>(() => ({ ...gradeSchema.parse(previous ?? gradeTemplate(attempt)), gradingId: id(), gradedBy: '手动评分' }))
  const update = (id: string, change: (r: Grade['results'][number]) => Grade['results'][number]) => setDraft(d => ({ ...d, results: d.results.map(r => r.questionId === id ? change(r) : r) }))
  return <Modal title="手动评分" close={close} wide>
    <form className="flow" onSubmit={e => { e.preventDefault(); onSave(draft) }}>
      <p className="muted">保存会创建一个新的评分版本。</p>
      {attempt.snapshot.exam.questions.map((q, i) => {
        const r = draft.results.find(result => result.questionId === q.id)!
        const answered = isAnswered(attempt.answers[q.id])
        return <div className="part flow" key={q.id}>
          <div className="toolbar"><strong>第 {i + 1} 题 · {q.points} 分</strong>{!answered && <Badge>未作答</Badge>}</div>
          {q.parts.length ? <div className="fields three">{q.parts.map(p => <label className="field" key={p.id}>小问 {p.id} / {p.points} 分
            <input type="number" min={0} max={partScoreable(attempt.answers[q.id], p.id) ? p.points : 0} step={0.01} aria-label={`第 ${i + 1} 题小问 ${p.id} 得分`}
              value={r.parts.find(x => x.id === p.id)?.score ?? 0} onChange={e => {
                const n = Number(e.target.value)
                update(q.id, current => { const parts = current.parts.map(x => x.id === p.id ? { ...x, score: n } : x); return { ...current, parts, score: sum(parts.map(x => x.score)) } })
              }} />
          </label>)}</div> : <label className="field">得分<input type="number" min={0} max={answered ? q.points : 0} step={0.01} value={r.score} onChange={e => { const score = Number(e.target.value); update(q.id, x => ({ ...x, score })) }} /></label>}
          <label className="field">扣分原因<input value={r.deductions} onChange={e => { const deductions = e.target.value; update(q.id, x => ({ ...x, deductions })) }} /></label>
        </div>
      })}
      <Notice message={error} kind="error" /><div className="actions end"><button type="button" className="btn" onClick={close}>取消</button><button className="btn primary" disabled={busy}>保存评分版本</button></div>
    </form>
  </Modal>
}

function ReviewNavigator({attempt,question,grade,scope,queue,disabled,navigate}:{
  attempt:Attempt;question:Question;grade:Grade;scope:string|null;queue?:string[];disabled:boolean;navigate:(path:string)=>void
}){
  const all=attempt.snapshot.exam.questions
  const scores=new Map(grade.results.map(r=>[r.questionId,r.score]))
  const wrong=all.filter(q=>(scores.get(q.id) ?? q.points)<q.points)
  const matches=queue ? wrong.filter(q=>queue.includes(q.id)) : []
  const mode=scope==='matches' && matches.includes(question) ? 'matches'
    : (scope==='wrong' || scope==='matches') && wrong.includes(question) ? 'wrong' : 'all'
  const range=(key:string)=>key==='matches'?matches:key==='wrong'?wrong:all
  const list=range(mode)
  const index=list.indexOf(question)
  function open(q:Question|undefined,nextMode=mode){
    if(!q || disabled || (q===question && nextMode===mode))return
    // Pin the selected grading version, even when a new one arrives mid-review.
    navigate('review/'+attempt.id+'/'+q.id+'?grading='+grade.gradingId+'&scope='+nextMode)
  }
  function changeScope(key:string){
    const next=range(key)
    open(next.includes(question)?question:next.find(q=>all.indexOf(q)>all.indexOf(question)) ?? next[0],key)
  }
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if(disabled || e.defaultPrevented || e.repeat || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.isComposing || e.keyCode===229 ||
        document.querySelector('dialog[open]') || (e.target as Element)?.closest?.('input,textarea,select,[contenteditable],[role=textbox]'))return
      if(e.key!=='ArrowLeft' && e.key!=='ArrowRight')return
      e.preventDefault()
      open(list[index+(e.key==='ArrowLeft'?-1:1)])
    }
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  })
  return <nav className="review-turns" aria-label="批改切题">
    <div className="review-range">
      <select aria-label="浏览范围" value={mode} disabled={disabled} onChange={e=>changeScope(e.target.value)}>
        <option value="all">整卷 · {all.length} 题</option>
        <option value="wrong" disabled={!wrong.length}>仅错题 · {wrong.length} 题</option>
        {!!matches.length && (mode==='matches' || matches.length<wrong.length) && <option value="matches">筛选结果 · {matches.length} 题</option>}
      </select>
      <select aria-label="跳转题号" value={question.id} disabled={disabled} onChange={e=>open(list.find(q=>q.id===e.target.value))}>
        {list.map(q=><option key={q.id} value={q.id}>第 {all.indexOf(q)+1} 题 · {scores.get(q.id)}/{q.points} 分</option>)}
      </select>
    </div>
    <div className="review-steps">
      <button className="btn small" title="上一题（←）" disabled={disabled || index<=0} onClick={()=>open(list[index-1])}><ChevronLeft size={16}/>上一题</button>
      <span aria-label="当前进度">{index+1} / {list.length}</span>
      <button className="btn small primary" title="下一题（→）" disabled={disabled || index>=list.length-1} onClick={()=>open(list[index+1])}>下一题<ChevronRight size={16}/></button>
    </div>
  </nav>
}

export function ReviewPage({ attempt, question: q, chosenGrade, scope, queue }: {
  attempt: Attempt; question: Question; chosenGrade?: string; scope:string|null; queue?:string[]
}) {
  const { state, apply, go, toast } = useApp()
  const allGrades = state.grades.filter(g => g.attemptId === attempt.id)
  const latest = allGrades.find(g => g.gradingId === chosenGrade) ?? allGrades.at(-1)
  const result = latest?.results.find(r => r.questionId === q.id)
  const answer = attempt.answers[q.id]
  const revisions = correctionsFor(state, attempt.id, q.id)
  const previous = revisions.at(-1)
  const tools=useInkTools()
  const local=useReviewDraft(attempt.id,q.id,previous)
  const [busy,setBusy]=useState(false)
  const [uploading,setUploading]=useState(0)
  const [failure,setFailure]=useState('')
  const [folded,setFolded]=useState(false)
  const [aiBusy,setAiBusy]=useState(false)
  const ai=useAiConfig()
  const [feedback,setFeedback]=useState<{text:string;revision:string;model:string}>()
  const aiFeedback=feedback?.revision===local.entry?.revision?feedback?.text:''
  const receiver=useRef<ImageHandle>(null)
  const writing=useRef<HTMLDivElement>(null)
  const extras=useRef<HTMLDivElement>(null)
  const feedbackRef=useRef<HTMLDivElement>(null)
  const pending=busy || aiBusy || uploading>0
  if (!result || !latest) return <Empty title="请先批改此答卷" />
  if(!local.entry)return local.failure
    ? <div className="flow"><Notice kind="error" message={local.failure}/><button className="btn" onClick={local.retry}>重试读取</button></div>
    : <p className="meta">正在恢复订正草稿…</p>
  const {text,reflection,status,images,draft,ink,remindAt}=local.entry
  const number=attempt.snapshot.exam.questions.indexOf(q)+1
  async function navigate(path:string){
    if(pending)return
    setBusy(true);setFailure('')
    try { await local.flush();go(path) }
    catch (error){setFailure(formatError(error))}
    finally {setBusy(false)}
  }
  async function save(){
    if(pending)return
    setBusy(true);setFailure('')
    try {
      await local.commit()
      toast('已保存订正版本。')
    } catch(error){setFailure(formatError(error))}
    finally {setBusy(false)}
  }
  async function runAiReview(){
    if(pending||!ai.hasKey||!latest||!local.entry)return
    setAiBusy(true);setFailure('')
    try{
      const snap=(await local.flush()) ?? local.entry
      const res=await reviewCorrectionWithAi({
        attempt,question:q,grade:latest,
        text:snap.text,reflection:snap.reflection,ink:snap.ink,images:snap.images,draft:snap.draft,
      })
      setFeedback({text:res.markdown,model:res.model,revision:snap.revision})
      requestAnimationFrame(()=>feedbackRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'}))
    }catch(error){setFailure(formatError(error))}
    finally{setAiBusy(false)}
  }
  async function retry() {
    setBusy(true)
    setFailure('')
    try {
      await local.flush()
      const root = attempt.retryOf ?? attempt.examId
      const attemptId = id()
      const next = await apply(draft => {
        if (draft.attempts.some(a => a.retryOf === root && !a.submittedAt && a.snapshot.exam.questions.length === 1 && a.snapshot.exam.questions[0].id === q.id)) return draft
        const stamp = now()
        const snapshot = { ...attempt.snapshot, exam: { ...attempt.snapshot.exam, id: id(), title: `复练 · ${attempt.snapshot.exam.title.replace(/^复练 · /, '')}`, kind: '专项强化' as const, questions: [q] } }
        return { ...draft, attempts: [...draft.attempts, { id: attemptId, examId: snapshot.exam.id, snapshot, retryOf: root, mode: 'practice', hintLog:{}, answers: {}, startedAt: stamp, updatedAt: stamp, elapsedMs: 0 }] }
      })
      const practice = next.attempts.find(a => a.id === attemptId) ?? next.attempts.find(a => a.retryOf === root && !a.submittedAt && a.snapshot.exam.questions[0].id === q.id)
      if (practice) go('attempt/' + practice.id)
    } catch (e) { setFailure(formatError(e)) }
    finally { setBusy(false) }
  }
  return <section className="review-desk" aria-label="批改与订正">
    <div className="review-heading">
      <div className="review-heading-info">
        <button className="text-button back" disabled={pending} onClick={()=>void navigate('wrongs')}><ArrowLeft size={15}/>返回错题本</button>
        <h1>批改与订正</h1>
        <span className="meta" title={attempt.snapshot.exam.title}>{attempt.snapshot.subject.name} / {attempt.snapshot.chapter.name} / {attempt.snapshot.exam.title} · {formatDate(attempt.submittedAt!)}</span>
      </div>
      <div className="actions">
        <button className="btn small" disabled={pending} onClick={()=>void navigate('results/'+attempt.id+'?grading='+latest.gradingId)}>返回评分明细</button>
        <button className="btn small" disabled={pending} onClick={()=>void retry()}><RotateCcw size={15}/>重新练习</button>
      </div>
    </div>
    <ReviewNavigator attempt={attempt} question={q} grade={latest} scope={scope} queue={queue} disabled={pending} navigate={navigate}/>
    <div className={'exam-spread review-spread'+(folded?' folded':'')}>
      <section className="exam-pane question-pane">
        <header>
          <div><strong>第 {number} 题</strong><span>{names[q.type]} · {latest.gradedBy}</span></div>
          <button className="text-button fold" aria-expanded={!folded} aria-controls="review-material" onClick={()=>setFolded(!folded)}>{folded?'展开材料':'收起材料'}</button>
          <Badge tone={result.score===q.points?'teal':'rose'}>{result.score} / {q.points} 分</Badge>
        </header>
        <div id="review-material" className="pane-scroll review-material" role="region" aria-label="原题、我的答案与批改解析" tabIndex={0}>
          <section className="review-block">
            <h2>原题</h2>
            <QuestionBody q={q}/>
            {optionsFor(q).map(o=><div className="inline-md" key={o.id}><Badge tone={answer?.selected.includes(o.id)?'teal':''}>{o.id}</Badge><Markdown text={o.text}/></div>)}
          </section>
          {(!q.parts.length || answer?.text || !!answer?.images.length) && <section className="review-block">
            <h2>我的答案</h2>
            <Markdown text={answer?.selected.length ? answer.selected.join('、') : answer?.text || (isAnswered(answer)?'见手写图片。':'未作答。')}/>
            {!!answer?.images.length && <ImageGallery images={answer.images}/>}
          </section>}
          {q.parts.map(p=>{
            const feedback=result.parts.find(item=>item.id===p.id)
            const part=answer?.parts[p.id]
            return <section className="review-block" key={p.id}>
              <div className="section-head"><h2>小问 {p.id}</h2><Badge tone={feedback?.score===p.points?'teal':'rose'}>{feedback?.score ?? 0} / {p.points} 分</Badge></div>
              <Markdown text={p.prompt}/>
              <div className="review-answer"><h3>我的答案</h3>
                <Markdown text={part?.text || (part?.images.length?'见手写图片。':answer?.images.length?'见整题手写图片。':'未作答。')}/>
                {!!part?.images.length && <ImageGallery images={part.images}/>}
              </div>
              {feedback?.feedback && <div><h3>小问评语</h3><Markdown text={feedback.feedback}/></div>}
              {p.answer && <div><h3>参考答案</h3><Markdown text={p.answer}/></div>}
            </section>
          })}
          <section className="review-block analysis-block">
            <h2>批改解析</h2>
            <div className="badges">{[...new Set([...result.errorTypes,...result.weakTags])].map(t=><Badge key={t} tone="amber">{t}</Badge>)}</div>
            {(result.correctAnswer || q.answer) && <div><h3>正确答案</h3><Markdown text={result.correctAnswer || q.answer}/></div>}
            {result.explanation && <div><h3>参考解析</h3><Markdown text={result.explanation}/></div>}
            {result.deductions && <div><h3>扣分原因</h3><Markdown text={result.deductions}/></div>}
            {!result.explanation && !result.deductions && !result.correctAnswer && !q.answer && <p className="meta">{q.parts.length?'请查看各小问的评分与评语。':'本次批改仅提供评分。'}</p>}
          </section>
        </div>
      </section>
      <section className="exam-pane answer-pane">
        <header className="review-pen-bar">
          <strong>手写订正</strong>
          <div className="ink-bar"><InkToolbar tools={tools}/></div>
        </header>
        <div ref={writing} className="pane-scroll review-writing" role="region" aria-label="我的订正" tabIndex={0} inert={busy || aiBusy}
          onPaste={e=>{
            if(e.defaultPrevented || !e.clipboardData.files.length)return
            e.preventDefault()
            void receiver.current?.ingest([...e.clipboardData.files])
          }}>
          <InkPad tools={tools} label="订正" draftKey={local.key} value={ink} compact={false} onBusy={local.onBusy}
            onSave={sheet=>local.change({ink:sheet})}/>
          <div ref={extras} className="review-extras flow">
            <Editor label="我的订正过程" value={text} change={text=>local.change({text})} draftKey={local.key+'/text'} onBusy={local.onBusy}
              help="也可以打字补充订正过程，或粘贴截图。" onFiles={files=>void receiver.current?.ingest(files)}/>
            <ImageGallery label="订正图片" receiver={receiver} images={images} draft={draft} onBusy={delta=>setUploading(n=>Math.max(0,n+delta))} add={(files: NewImage[])=>{
              const next=new Map([...draft,...files.map(img=>[img.id,img.dataUrl] as const)])
              return local.change({draft:next,images:[...images,...files.map(({dataUrl:_dataUrl,...ref})=>ref)]})
            }} change={images=>void local.change({images})}/>
            <Editor label="心得与错误总结" value={reflection} change={reflection=>local.change({reflection})} draftKey={local.key+'/reflection'} onBusy={local.onBusy}/>
            <div className="fields two">
              <label className="field">订正状态<select aria-label="订正状态" value={status} onChange={e=>void local.change({status:e.target.value as Correction['state']})}>{reviewStates.map(s=><option key={s}>{s}</option>)}</select></label>
              <label className="field">下次复习日期<input type="date" value={remindAt} onChange={e=>void local.change({remindAt:e.target.value})}/></label>
            </div>
            {directAi && <div className="toolbar wrap">
              <small className="meta">点评会发送原题、扣分原因、订正与心得{q.media.length || images.length || ink?.strokes.length ? '，含题图、手写或订正图片 · '+ai.config.vlmModel : ' · '+ai.config.llmModel}。点评仅供本次查看。</small>
              {ai.hasKey && <AiSetup />}
            </div>}
            {aiFeedback && <div ref={feedbackRef} className="part flow" aria-label="AI 订正点评">
              <div className="toolbar"><strong>AI 订正点评（{feedback?.model}）</strong><button type="button" className="text-button" onClick={()=>setFeedback(undefined)}>收起</button></div>
              <Markdown text={aiFeedback}/>
            </div>}
            {!!revisions.length && <details className="review-history"><summary>订正历史 · {revisions.length} 个版本</summary>
              {[...revisions].reverse().map(c=><div className="history-item" key={c.id}><div className="toolbar"><strong>{formatDate(c.createdAt)}</strong><Badge>{c.state}</Badge></div>
                <Markdown text={c.text}/><Markdown text={c.reflection}/>{c.remindAt && <p className="meta">计划复习 {c.remindAt}</p>}{!!c.images.length && <ImageGallery images={c.images}/>}</div>)}
            </details>}
          </div>
        </div>
        {(local.failure || failure) && <div className="review-save-error"><Notice message={local.failure || failure} kind="error"/>
          {local.failure && <button className="text-button" onClick={()=>{setFailure('');local.retry()}}>重试保存草稿</button>}
        </div>}
        <div className="review-save">
          <button className="text-button" onClick={()=>writing.current?.scrollTo({top:0})}>手写</button>
          <button className="text-button" onClick={()=>extras.current?.scrollIntoView({block:'start'})}>文字与图片</button>
          <small className="meta" role="status">{local.message}</small>
          {directAi && !ai.hasKey && <AiSetup />}
          {directAi && ai.hasKey && <button className="btn small" title="发送原题、扣分原因及本次订正文字和图片，获取点评" disabled={pending || (!text.trim() && !reflection.trim() && !images.length && !ink?.strokes.length)} onClick={()=>void runAiReview()}><Sparkles size={14}/>{aiBusy?'AI 点评中…':'AI 点评订正'}</button>}
          <button className="btn primary small" disabled={pending || local.saved} onClick={()=>void save()}>保存订正</button>
        </div>
      </section>
    </div>
  </section>
}
