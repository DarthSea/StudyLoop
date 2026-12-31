import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { CheckCircle2, Clipboard, FileCode2, FileText, ImagePlus, ListPlus, Pencil, Plus, Sparkles, Trash2, Upload } from 'lucide-react'
import { useApp } from './context'
import { difficulties, examTypes, formatError, id, installQuestionSets, maxScore, names, parseInput, parseQuestionInput, questionSetSchema, snapshotOf, type Question, type QuestionSet } from './model'
import { Badge, Notice, QuestionPreview } from './ui'
import { copy, stringify } from './export'
import { markdownExample, questionExample, questionPrompt } from './protocol'
import { readPicture } from './storage'
import { chatUrl } from './model'
import { directAi } from './reviewProtocol'
import { AiSetup } from './settings'
import { generateAiQuestionSet, useAiConfig } from './ai'

type DraftQuestion = Omit<Question, 'graph'> & { graphText: string }
const emptyQuestion = (): DraftQuestion => ({ id: id(), type: 'short', prompt: '', points: 5, options: [], difficulty: '中等', tags: [], source: '', parts: [], answer: '', rubric: '', media: [], graphText: '' })

type Prepared={name:string;subject:string;chapter:string;text:string;citations:Question['citations']}
// One in-memory form per workspace. Never serialize prompts, source links or pending images.
export type ImportDraft = {
  route:string; context:string; value:string; title:string; subject:string; chapter:string; section:string
  kind:QuestionSet['exam']['kind']; minutes:string; questions:DraftQuestion[]; opened:number; examId:string
  preview?:QuestionSet[]; source:string; aiPrompt:string; aiCount:string; aiDifficulty:Question['difficulty']|''
  aiImages:{name:string;dataUrl:string}[]
}
export function ImportPage({ params,prepared,session,selectTab }: {
  params:URLSearchParams;prepared?:Prepared;session?:RefObject<ImportDraft|undefined>
  selectTab?:(tab:string)=>void
}) {
  const { state, apply, go, toast } = useApp()
  const editing = state.papers.find(p => p.id === params.get('edit'))
  const original = editing ? snapshotOf(state, editing) : undefined
  const route=params.toString()
  const context=[params.get('edit'),params.get('section')].join('/')
  const [saved]=useState(()=>session?.current?.context===context ? session.current : undefined)
  const resume=saved?.route===route
  const requested=params.get('tab')
  const initialTab=directAi && requested==='ai' ? 'ai' : requested==='text' ? 'text'
    : original || prepared || params.has('manual') || requested==='manual' ? 'manual' : 'text'
  const [localTab, changeLocalTab]=useState(initialTab)
  const tab=selectTab ? initialTab : localTab
  const setTab=selectTab ?? changeLocalTab
  const [value, setValue] = useState(saved?.value ?? (original ? stringify(original) : ''))
  const [title, setTitle] = useState(saved?.title ?? original?.exam.title ?? (prepared?prepared.name+' · 练习':''))
  const [subject, setSubject] = useState(saved?.subject ?? original?.subject.id ?? state.subjects.find(s=>!s.archived&&s.name===prepared?.subject)?.id ?? state.chapters.find(c => c.id === state.sections.find(s => s.id === params.get('section'))?.chapterId)?.subjectId ?? '')
  const [chapter, setChapter] = useState(saved?.chapter ?? original?.chapter.id ?? state.chapters.find(c=>!c.archived&&c.subjectId===subject&&c.name===prepared?.chapter)?.id ?? state.sections.find(s => s.id === params.get('section'))?.chapterId ?? '')
  const [section, setSection] = useState(saved?.section ?? original?.section.id ?? params.get('section') ?? '')
  const [kind, setKind] = useState<QuestionSet['exam']['kind']>(saved?.kind ?? original?.exam.kind ?? '小节测验')
  const [minutes, setMinutes] = useState(saved?.minutes ?? original?.exam.minutes?.toString() ?? '')
  const [questions, setQuestions] = useState<DraftQuestion[]>(saved?.questions ?? original?.exam.questions.map(({ graph, ...q }) => ({ ...q, graphText: graph ? stringify(graph) : '' })) ??
    [prepared?{...emptyQuestion(),prompt:prepared.text,citations:prepared.citations}:emptyQuestion()])
  const [opened, setOpened] = useState(saved?.opened ?? 0)
  const [examId] = useState(saved?.examId ?? original?.exam.id ?? id())
  const [preview, setPreview] = useState<QuestionSet[] | undefined>(resume ? saved.preview : undefined)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [source, setSource] = useState(saved?.source ?? editing?.chatSource?.url ?? '')
  const ai = useAiConfig()
  const [aiPrompt, setAiPrompt] = useState(saved?.aiPrompt ?? '')
  const [aiCount, setAiCount] = useState(saved?.aiCount ?? '4')
  const [aiDifficulty, setAiDifficulty] = useState<Question['difficulty'] | ''>(saved?.aiDifficulty ?? '')
  const [aiImages, setAiImages] = useState<{ name: string; dataUrl: string }[]>(saved?.aiImages ?? [])
  const [aiBusy, setAiBusy] = useState(false)
  const [readingImages, setReadingImages] = useState(false)
  const result = useRef<HTMLElement>(null)
  const resultMounted = useRef(false)
  useLayoutEffect(()=>{
    resultMounted.current=true
    return ()=>{resultMounted.current=false}
  },[])
  const committing = useRef(false)
  const generating = useRef(false)
  const [loadingFile, setLoadingFile] = useState(false)
  useLayoutEffect(()=>{
    if (session && !committing.current) session.current={
      route,context,value,title,subject,chapter,section,kind,minutes,questions,opened,examId,preview,source,
      aiPrompt,aiCount,aiDifficulty,aiImages,
    }
  })
  useEffect(() => {
    if (!preview) return
    result.current?.focus({ preventScroll: true })
    result.current?.scrollIntoView({ block:'start' })
  }, [preview])
  const changed = () => { setPreview(undefined); setMessage('') }
  const previousTab=useRef(tab)
  useLayoutEffect(()=>{
    if (previousTab.current!==tab) {
      previousTab.current=tab
      changed()
    }
  },[tab])

  async function addAiFiles(files: File[]) {
    if (!files.length || readingImages || aiBusy) return
    setReadingImages(true)
    try {
      if (files.length + aiImages.length > 6) throw new Error('单次最多添加 6 张试卷或教材图片。')
      const loaded = await Promise.all(files.map(async f => ({ name: f.name.slice(0, 120), dataUrl: await readPicture(f) })))
      setAiImages(prev => [...prev, ...loaded])
      changed()
    } catch (error) { setMessage(formatError(error)) }
    finally { setReadingImages(false) }
  }

  async function runAiGenerate() {
    if (!ai.hasKey || generating.current || readingImages || committing.current) return
    if (minutes && (!Number.isInteger(Number(minutes)) || Number(minutes) < 1 || Number(minutes) > 1440)) {
      setMessage('考试时长须为 1 至 1440 分钟的整数。')
      return
    }
    const count = Number(aiCount)
    if (!aiImages.length && (!Number.isInteger(count) || count < 1 || count > 20)) {
      setMessage('目标题数须为 1 至 20 之间的整数。')
      return
    }
    if (!aiPrompt.trim() && !aiImages.length) {
      setMessage('请填写出题要求，或上传试卷与教材图片后再生成。')
      return
    }
    generating.current = true
    setAiBusy(true); setMessage(''); setPreview(undefined)
    try {
      const subjObj = state.subjects.find(s => s.id === subject)
      const chapObj = state.chapters.find(c => c.id === chapter)
      const sectObj = state.sections.find(s => s.id === section)
      const res = await generateAiQuestionSet({
        prompt: aiPrompt,
        images: aiImages,
        subject: subjObj ? { id: subjObj.id, name: subjObj.name } : undefined,
        chapter: chapObj ? { id: chapObj.id, name: chapObj.name } : undefined,
        section: sectObj ? { id: sectObj.id, name: sectObj.name } : undefined,
        kind,
        title: title.trim() || undefined,
        minutes: minutes ? Number(minutes) : undefined,
        questionCount: count,
        difficulty: aiDifficulty,
        editingId: editing?.id,
      }, state)
      installQuestionSets(state, res.sets, editing?.id)
      if (previousTab.current !== 'ai') return
      setPreview(res.sets)
      if (resultMounted.current) toast(res.usedVlm ? `已通过 ${res.model} 识图生成试卷预览。` : `已通过 ${res.model} 生成试卷预览。`)
    } catch (error) {
      setMessage(formatError(error))
    } finally {
      generating.current = false
      setAiBusy(false)
    }
  }

  function formSet() {
    return questionSetSchema.parse({
      type: 'QuestionSet', schemaVersion: 1,
      subject: state.subjects.find(s => s.id === subject), chapter: state.chapters.find(c => c.id === chapter), section: state.sections.find(s => s.id === section),
      exam: { id: examId, title, kind, minutes: minutes ? Number(minutes) : undefined, demo: original?.exam.demo ?? false,
        questions: questions.map(({ graphText, ...q }) => ({ ...q, graph: graphText.trim() ? parseInput(graphText) : undefined })) },
    })
  }
  function validate(e: FormEvent) {
    e.preventDefault()
    if (tab === 'ai' || loadingFile || committing.current) return
    try {
      const sets = tab === 'manual' ? [formSet()] : parseQuestionInput(value)
      installQuestionSets(state, sets, editing?.id)
      setMessage('')
      setPreview(sets)
    } catch (error) {
      setMessage(formatError(error))
      setPreview(undefined)
    }
  }
  async function commit(start = false) {
    if (!preview || committing.current || generating.current || readingImages || loadingFile) return
    committing.current = true
    setBusy(true)
    try {
      const url = source.trim() ? chatUrl.parse(source.trim()) : undefined
      await apply(draft => {
        const next = installQuestionSets(draft, preview, editing?.id)
        for (const set of preview) {
          const paper = next.papers.find(p => p.id === set.exam.id)!
          const previous = draft.papers.find(p => p.id === set.exam.id)?.chatSource
          paper.chatSource = previous?.cloud ? previous : url ? { bound: false, url } : undefined
        }
        return next
      })
      if (session) session.current=undefined
      toast(editing ? '已保存新题目版本，原答卷保留交卷时的题目。' : `已导入 ${preview.length} 份试卷。`)
      const first = preview[0]
      const target = preview.length === 1 ? (start ? '?paper=' : '?focus=') + first.exam.id : ''
      go('library/' + first.subject.id + target)
    } catch (error) {
      result.current?.scrollIntoView({ block:'start' })
      committing.current = false
      setMessage(formatError(error))
      setBusy(false)
    }
  }
  async function loadFile(file?: File) {
    if (!file || loadingFile) return
    setLoadingFile(true)
    try { const raw = await file.text(); setTab('text'); setValue(raw); changed() }
    catch (error) { setMessage(formatError(error)) }
    finally { setLoadingFile(false) }
  }
  function patch(index: number, question: Partial<DraftQuestion>) {
    setQuestions(current => current.map((q, i) => i === index ? { ...q, ...question } : q))
    changed()
  }
  async function copyIt(text: string) {
    try { await copy(text); toast('已复制到剪贴板。') }
    catch (error) { toast(formatError(error), true) }
  }
  const sourceField = !editing?.chatSource?.cloud && <label className="field">来源聊天（选填）
        <input type="url" aria-label="来源聊天链接" placeholder="https://chatgpt.com/c/…　仅保存在本机" value={source} onChange={e => { setSource(e.target.value); setMessage('') }} />
      </label>
  const options = [
    state.subjects.find(s=>s.id===subject)?.name,
    state.chapters.find(c=>c.id===chapter)?.name,
    state.sections.find(s=>s.id===section)?.name,
    title.trim(), minutes && minutes + ' 分钟', kind, aiDifficulty, source.trim() && '已填来源',
  ].filter(Boolean).join(' · ')
  return <>
    <div className={tab === 'ai' ? 'page-title ai-import-title' : 'page-title'}><div><span className="section-index">STUDYLOOP　/　IMPORT</span><h1>{editing ? '编辑试卷' : '题目导入与编辑'}</h1><p>{editing ? editing.title : (!directAi ? '粘贴、上传或手动编辑试卷。' : '可粘贴、上传、手动编辑，也可用 AI 出题或拍题。') + '先预览，确认后才入库。'}</p></div>
      <button className="btn" onClick={() => go('protocol')}><FileCode2 size={17} />查看协议</button></div>
    <section className="card flow import-sheet" inert={busy || loadingFile}>
      {tab !== 'ai' && sourceField}
      <div className="tabs" aria-label="题目录入方式" inert={aiBusy || readingImages}>
        <button aria-pressed={tab === 'text'} className={tab === 'text' ? 'active' : ''} onClick={() => setTab('text')}><FileText size={16} />粘贴或上传</button>
        <button aria-pressed={tab === 'manual'} className={tab === 'manual' ? 'active' : ''} onClick={() => setTab('manual')}><Pencil size={16} />手动编辑</button>
        {directAi && <button aria-pressed={tab === 'ai'} className={tab === 'ai' ? 'active' : ''} onClick={() => setTab('ai')}><Sparkles size={16} />AI 出题与识图</button>}
      </div>
      <form className="flow" onSubmit={validate}>
        {tab === 'ai' ? <div className="flow ai-compose" inert={aiBusy} onPaste={e => {
          if (!e.clipboardData.files.length) return
          e.preventDefault()
          void addAiFiles([...e.clipboardData.files])
        }}>
          <div className="toolbar wrap ai-model">
            <span className="meta">{aiImages.length ? `VLM 识图 · ${ai.config.vlmModel}` : `LLM 出题 · ${ai.config.llmModel}`}</span>
            <AiSetup label="先去设置 API 密钥" />
          </div>
          <label className="field">出题要求或识图说明
            <textarea rows={3} aria-label="出题要求或识图说明" value={aiPrompt} onChange={e => { setAiPrompt(e.target.value); changed() }} placeholder="描述考点、题型或要求，也可直接粘贴、上传试卷照片。" />
          </label>
          <div className="toolbar wrap ai-inputs">
            <div className="actions wrap">
              <label className="btn file-button"><ImagePlus size={16} />拍题或上传图片<input type="file" multiple accept="image/*" aria-label="上传试卷或教材图片" onChange={e => { void addAiFiles([...(e.target.files ?? [])]); e.target.value = '' }} /></label>
              {aiImages.length > 0 && <Badge tone="teal">已附 {aiImages.length} 张图</Badge>}
            </div>
            {aiImages.length ? <div className="actions wrap ai-files">
              {aiImages.map((img, i) => <button className="btn small" type="button" key={i} aria-label={'移除图片 ' + img.name} disabled={readingImages}
                onClick={() => { setAiImages(list => list.filter((_, j) => j !== i)); changed() }}>
                <Trash2 size={14} /><span>{img.name}</span>
              </button>)}
            </div> : <label className="field ai-count">目标题数<input type="number" min={1} max={20} value={aiCount} onChange={e => { setAiCount(e.target.value); changed() }} /></label>}
          </div>
          <details className="ai-options">
            <summary>目录与试卷设置 <span className="meta">{options}</span></summary>
            <div className="fields three">
              <label className="field">所属科目（可选）<select value={subject} onChange={e => { setSubject(e.target.value); setChapter(''); setSection(''); changed() }}><option value="">由 AI 自动命名科目</option>{state.subjects.filter(s => !s.archived).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label className="field">所属章节（可选）<select disabled={!subject} value={chapter} onChange={e => { setChapter(e.target.value); setSection(''); changed() }}><option value="">由 AI 自动命名章节</option>{state.chapters.filter(c => !c.archived && c.subjectId === subject).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label className="field">所属小节（可选）<select disabled={!chapter} value={section} onChange={e => { setSection(e.target.value); changed() }}><option value="">由 AI 自动命名小节</option>{state.sections.filter(s => !s.archived && s.chapterId === chapter).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label className="field">试卷标题（可选）<input value={title} onChange={e => { setTitle(e.target.value); changed() }} /></label>
              <label className="field">考试时长（分钟，可选）<input type="number" min={1} max={1440} value={minutes} onChange={e => { setMinutes(e.target.value); changed() }} /></label>
              <label className="field">考试类型<select value={kind} onChange={e => { setKind(e.target.value as typeof kind); changed() }}>{examTypes.map(t => <option key={t}>{t}</option>)}</select></label>
              <label className="field">难度倾向<select value={aiDifficulty} onChange={e => { setAiDifficulty(e.target.value as Question['difficulty'] | ''); changed() }}><option value="">均衡分布</option>{difficulties.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
            </div>
            {sourceField}
          </details>
          <p className="meta">将发送要求、目录、试卷参数和所附图片（含文件名，最多 6 张）。</p>
        </div> : tab === 'text' ? <>
          <div className="actions wrap">
            <label className="btn file-button"><Upload size={16} />上传 JSON / Markdown<input type="file" accept=".json,.md,.markdown,.txt" onChange={e => { void loadFile(e.target.files?.[0]); e.target.value = '' }} /></label>
            <button className="btn" type="button" onClick={() => { setValue(markdownExample); changed() }}>载入 Markdown 示例</button>
            <button className="btn" type="button" onClick={() => void copyIt(stringify(questionExample))}><Clipboard size={16} />复制 JSON 模板</button>
            <button className="btn" type="button" onClick={() => void copyIt(questionPrompt)}><Clipboard size={16} />复制 AI 出题提示词</button>
          </div>
          <label className="field">试卷内容<textarea className="code-input" rows={13} aria-label="试卷内容" spellCheck={false} value={value} onChange={e => { setValue(e.target.value); changed() }} placeholder="粘贴 QuestionSet JSON、对象数组或 StudyLoop Markdown 试卷…" required /></label>
        </> : <>
          <div className="fields three">
            <label className="field">所属科目<select required value={subject} onChange={e => { setSubject(e.target.value); setChapter(''); setSection(''); changed() }}><option value="">请选择科目</option>{state.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label className="field">所属章节<select required value={chapter} onChange={e => { setChapter(e.target.value); setSection(''); changed() }}><option value="">请选择章节</option>{state.chapters.filter(c => c.subjectId === subject).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label className="field">所属小节<select required value={section} onChange={e => { setSection(e.target.value); changed() }}><option value="">请选择小节</option>{state.sections.filter(s => s.chapterId === chapter).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label className="field">试卷标题<input required maxLength={160} value={title} onChange={e => { setTitle(e.target.value); changed() }} /></label>
            <label className="field">考试类型<select value={kind} onChange={e => { setKind(e.target.value as typeof kind); changed() }}>{examTypes.map(t => <option key={t}>{t}</option>)}</select></label>
            <label className="field">建议考试分钟数<input type="number" min={1} max={1440} value={minutes} onChange={e => { setMinutes(e.target.value); changed() }} /></label>
          </div>
          <div className="toolbar"><small className="muted">可在科目与试卷页面新增章节和小节。</small><button type="button" className="text-button" onClick={() => go('library')}>打开科目管理</button></div>
          {questions.map((q, i) => <div className="draft-question" key={q.id}>
            <div className="toolbar"><button type="button" className="text-button" onClick={() => setOpened(opened === i ? -1 : i)}>{i + 1}. {names[q.type]} · {q.points} 分 {q.prompt.trim() && '· ' + q.prompt.trim().slice(0, 30)}</button><button type="button" className="icon danger-text" disabled={questions.length === 1} aria-label={`删除第 ${i + 1} 题`} onClick={() => { setQuestions(list => list.filter((_, j) => j !== i)); setOpened(0); changed() }}><Trash2 size={16} /></button></div>
            {opened === i && <QuestionEditor question={q} change={next => patch(i, next)} error={setMessage} />}
          </div>)}
          <div><button type="button" className="btn" onClick={() => { setOpened(questions.length); setQuestions(list => [...list, emptyQuestion()]); changed() }}><ListPlus size={17} />新增题目</button></div>
        </>}
        {!preview && <Notice message={message} kind="error" />}
        {aiBusy && <p className="meta" role="status">正在生成预览，请留在本页。暂未写入题库。</p>}
        <div className="actions">
          {tab === 'ai'
            ? <button type="button" className="btn primary" disabled={!ai.hasKey || aiBusy || readingImages} onClick={() => void runAiGenerate()}><Sparkles size={16} />{aiBusy ? '生成中…' : readingImages ? '正在读取图片…' : 'AI 生成并预览'}</button>
            : <button className="btn primary"><CheckCircle2 size={16} />校验并预览</button>}
        </div>
      </form>
    </section>
    {preview && <section ref={result} tabIndex={-1} className="card flow import-preview" aria-label="导入预览">
      <Notice message={message} kind="error" />
      <div className="section-head"><div><h2>导入预览</h2><p className="muted">校验通过 · 共 {preview.length} 份试卷 · 尚未入库</p></div>
        <div className="actions wrap" inert={busy || aiBusy || readingImages || loadingFile}>
          {!editing && preview.length === 1 && <button className="btn primary" onClick={() => void commit(true)}>确认导入并开始作答</button>}
          <button className={editing || preview.length > 1 ? 'btn primary' : 'btn'} onClick={() => void commit()}>{editing ? '保存修改' : '确认导入'}</button>
        </div></div>
      {busy ? <p role="status">正在保存试卷…</p> : !editing && <p className="meta">「确认导入」只保存到题库。{preview.length === 1 && '选择开始作答后，还可设置练习模式或计时考试。'}</p>}
      {tab === 'ai' && <button className="text-button" disabled={busy || aiBusy || readingImages} onClick={() => {
        if (value.trim() && !window.confirm('用生成的试卷替换粘贴区已有的内容？')) return
        setValue(stringify(preview.length === 1 ? preview[0] : preview))
        setTab('text')
        changed()
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.import-sheet .code-input')?.focus())
      }}>转到粘贴区编辑 JSON</button>}
      {preview.map(set => <div className="preview-paper" key={set.exam.id}>
        <div className="section-head"><div><h3>{set.exam.title}</h3><p className="meta">{set.subject.name} / {set.chapter.name} / {set.section.name}</p></div><Badge>{maxScore(set)} 分</Badge></div>
        <QuestionPreview questions={set.exam.questions} />
      </div>)}
    </section>}
  </>
}

function QuestionEditor({ question: q, change, error }: { question: DraftQuestion; change: (part: Partial<DraftQuestion>) => void; error: (message: string) => void }) {
  const choice = q.type === 'single' || q.type === 'multiple'
  const subjective = !choice && q.type !== 'trueFalse'
  function setType(type: Question['type']) {
    const newChoice = type === 'single' || type === 'multiple'
    change({ type, options: newChoice ? q.options.length ? q.options : [{ id: 'A', text: '' }, { id: 'B', text: '' }] : [],
      parts: newChoice || type === 'trueFalse' ? [] : q.parts })
  }
  async function media(files: File[]) {
    try {
      if (files.length + q.media.length > 10) throw new Error('每题最多添加 10 张题图。')
      const added = await Promise.all(files.map(async file => ({ alt: file.name.slice(0, 160), dataUrl: await readPicture(file) })))
      change({ media: [...q.media, ...added] })
    } catch (e) { error(formatError(e)) }
  }
  return <div className="flow question-fields">
    <div className="fields three">
      <label className="field">题型<select value={q.type} onChange={e => setType(e.target.value as Question['type'])}>{Object.entries(names).map(([type, name]) => <option key={type} value={type}>{name}</option>)}</select></label>
      <label className="field">分值<input type="number" min={0.01} max={10000} step={0.01} required value={q.points} onChange={e => change({ points: Number(e.target.value) })} /></label>
      <label className="field">难度<select value={q.difficulty} onChange={e => change({ difficulty: e.target.value as Question['difficulty'] })}>{difficulties.map(t => <option key={t}>{t}</option>)}</select></label>
    </div>
    <label className="field">题干<textarea required value={q.prompt} onChange={e => change({ prompt: e.target.value })} rows={5} placeholder="可使用 Markdown、表格、代码块与 $LaTeX$" /></label>
    <div className="fields two">
      <label className="field">知识点标签（逗号分隔）<input key={q.id + '-tags'} defaultValue={q.tags.join('，')} onChange={e => change({ tags: e.target.value.split(/[,，、]/).map(v => v.trim()).filter(Boolean) })} /></label>
      <label className="field">来源<input value={q.source} onChange={e => change({ source: e.target.value })} /></label>
    </div>
    {choice && <div className="flow">
      {q.options.map((o, i) => <div className="input-row" key={o.id}><strong>{o.id}</strong><input required aria-label={`选项 ${o.id}`} value={o.text} onChange={e => change({ options: q.options.map((opt, j) => j === i ? { ...opt, text: e.target.value } : opt) })} />
        <button type="button" className="icon" disabled={q.options.length <= 2} aria-label="删除选项" onClick={() => change({ options: q.options.filter((_, j) => j !== i).map((opt, j) => ({ ...opt, id: String.fromCharCode(65 + j) })) })}><Trash2 size={15} /></button></div>)}
      <div><button className="btn small" type="button" disabled={q.options.length >= 26} onClick={() => change({ options: [...q.options, { id: String.fromCharCode(65 + q.options.length), text: '' }] })}><Plus size={15} />添加选项</button></div>
    </div>}
    {subjective && <div className="flow">
      {q.parts.map((part, i) => {
        const setPart = (next: Partial<typeof part>) => change({ parts: q.parts.map((p, j) => i === j ? { ...p, ...next } : p) })
        return <div className="part flow" key={part.id}>
          <div className="toolbar"><strong>小问 {i + 1}</strong><button type="button" className="icon" aria-label="删除小问" onClick={() => change({ parts: q.parts.filter(p => p.id !== part.id) })}><Trash2 size={15} /></button></div>
          <div className="fields three"><label className="field">小问 ID<input readOnly value={part.id} /></label><label className="field">小问分值<input type="number" step={0.01} min={0.01} max={10000} required value={part.points} onChange={e => setPart({ points: Number(e.target.value) })} /></label></div>
          <label className="field">小问题干<textarea required value={part.prompt} onChange={e => setPart({ prompt: e.target.value })} /></label>
          <div className="fields two"><label className="field">小问参考答案<textarea value={part.answer} onChange={e => setPart({ answer: e.target.value })} /></label><label className="field">小问评分标准<textarea value={part.rubric} onChange={e => setPart({ rubric: e.target.value })} /></label></div>
        </div>
      })}
      <div><button className="btn small" type="button" onClick={() => change({ parts: [...q.parts, { id: id(), prompt: '', points: 5, answer: '', rubric: '' }] })}><Plus size={15} />添加小问</button></div>
    </div>}
    <details><summary>题图、参考答案和评分标准</summary>
      <div className="flow inset">
        <div className="actions wrap"><label className="btn file-button"><Upload size={15} />添加题图<input type="file" multiple accept="image/*" onChange={e => { void media([...(e.target.files ?? [])]); e.target.value = '' }} /></label>
          {q.media.map((img, i) => <button className="btn small" type="button" key={i} onClick={() => change({ media: q.media.filter((_, j) => j !== i) })}><Trash2 size={14} />{img.alt}</button>)}</div>
        <label className="field">图形数据（可选 graph JSON）<textarea className="code-input" value={q.graphText} onChange={e => change({ graphText: e.target.value })} placeholder='{"nodes":[{"id":"a","label":"A","x":40,"y":50}],"edges":[]}' /></label>
        <div className="fields two"><label className="field">参考答案<textarea value={q.answer} onChange={e => change({ answer: e.target.value })} /></label><label className="field">评分标准<textarea value={q.rubric} onChange={e => change({ rubric: e.target.value })} /></label></div>
      </div>
    </details>
  </div>
}
