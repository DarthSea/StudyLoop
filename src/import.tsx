import { useState, type FormEvent } from 'react'
import { CheckCircle2, Clipboard, FileCode2, FileText, ListPlus, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { useApp } from './context'
import { difficulties, examTypes, formatError, id, installQuestionSets, maxScore, names, optionsFor, parseInput, parseQuestionInput, questionSetSchema, snapshotOf, type Question, type QuestionSet } from './model'
import { Badge, Markdown, Notice, QuestionBody } from './ui'
import { copy, stringify } from './export'
import { markdownExample, questionExample, questionPrompt } from './protocol'
import { readPicture } from './storage'
import { chatUrl } from './model'

type DraftQuestion = Omit<Question, 'graph'> & { graphText: string }
const emptyQuestion = (): DraftQuestion => ({ id: id(), type: 'short', prompt: '', points: 5, options: [], difficulty: '中等', tags: [], source: '', parts: [], answer: '', rubric: '', media: [], graphText: '' })

type Prepared={name:string;subject:string;chapter:string;text:string;citations:Question['citations']}
export function ImportPage({ params,prepared }: { params: URLSearchParams;prepared?:Prepared }) {
  const { state, apply, go, toast } = useApp()
  const editing = state.papers.find(p => p.id === params.get('edit'))
  const original = editing ? snapshotOf(state, editing) : undefined
  const [tab, setTab] = useState(original || prepared || params.has('manual') ? 'manual' : 'text')
  const [value, setValue] = useState(original ? stringify(original) : '')
  const [title, setTitle] = useState(original?.exam.title ?? (prepared?prepared.name+' · 练习':''))
  const [subject, setSubject] = useState(original?.subject.id ?? state.subjects.find(s=>!s.archived&&s.name===prepared?.subject)?.id ?? state.chapters.find(c => c.id === state.sections.find(s => s.id === params.get('section'))?.chapterId)?.subjectId ?? '')
  const [chapter, setChapter] = useState(original?.chapter.id ?? state.chapters.find(c=>!c.archived&&c.subjectId===subject&&c.name===prepared?.chapter)?.id ?? state.sections.find(s => s.id === params.get('section'))?.chapterId ?? '')
  const [section, setSection] = useState(original?.section.id ?? params.get('section') ?? '')
  const [kind, setKind] = useState<QuestionSet['exam']['kind']>(original?.exam.kind ?? '小节测验')
  const [minutes, setMinutes] = useState(original?.exam.minutes?.toString() ?? '')
  const [questions, setQuestions] = useState<DraftQuestion[]>(original?.exam.questions.map(({ graph, ...q }) => ({ ...q, graphText: graph ? stringify(graph) : '' })) ??
    [prepared?{...emptyQuestion(),prompt:prepared.text,citations:prepared.citations}:emptyQuestion()])
  const [opened, setOpened] = useState(0)
  const [examId] = useState(original?.exam.id ?? id())
  const [preview, setPreview] = useState<QuestionSet[]>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [source, setSource] = useState(editing?.chatSource?.url ?? '')
  const changed = () => { setPreview(undefined); setMessage('') }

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
  async function commit() {
    if (!preview) return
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
      toast(editing ? '已保存新题目版本，原答卷保留交卷时的题目。' : `已导入 ${preview.length} 份试卷。`)
      go('library/' + preview[0].subject.id)
    } catch (error) { setMessage(formatError(error)); setBusy(false) }
  }
  async function loadFile(file?: File) {
    if (!file) return
    try { const raw = await file.text(); setTab('text'); setValue(raw); changed() }
    catch (error) { setMessage(formatError(error)) }
  }
  function patch(index: number, question: Partial<DraftQuestion>) {
    setQuestions(current => current.map((q, i) => i === index ? { ...q, ...question } : q))
    changed()
  }
  async function copyIt(text: string) {
    try { await copy(text); toast('已复制到剪贴板。') }
    catch (error) { toast(formatError(error), true) }
  }
  return <>
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　IMPORT</span><h1>{editing ? '编辑试卷' : '题目导入与编辑'}</h1><p>{editing ? editing.title : '粘贴 AI 生成的试卷，先校验并预览，再保存到题库。'}</p></div>
      <button className="btn" onClick={() => go('protocol')}><FileCode2 size={17} />查看协议</button></div>
    <section className="card flow import-sheet">
      {!editing?.chatSource?.cloud && <label className="field">来源聊天（选填）
        <input type="url" aria-label="来源聊天链接" placeholder="https://chatgpt.com/c/…　仅保存在本机" value={source} onChange={e => setSource(e.target.value)} />
      </label>}
      <div className="tabs" aria-label="题目录入方式">
        <button className={tab === 'text' ? 'active' : ''} onClick={() => { setTab('text'); changed() }}><FileText size={16} />粘贴或上传</button>
        <button className={tab === 'manual' ? 'active' : ''} onClick={() => { setTab('manual'); changed() }}><Pencil size={16} />手动编辑</button>
      </div>
      <form className="flow" onSubmit={validate}>
        {tab === 'text' ? <>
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
        <Notice message={message} kind="error" />
        <div className="actions"><button className="btn primary"><CheckCircle2 size={16} />校验并预览</button></div>
      </form>
    </section>
    {preview && <section className="card flow" aria-label="导入预览">
      <div className="section-head"><div><h2>导入预览</h2><p className="muted">校验通过 · 共 {preview.length} 份试卷</p></div>
        <button className="btn primary" disabled={busy} onClick={() => void commit()}>{editing ? '保存修改' : '确认导入'}</button></div>
      {preview.map(set => <div className="preview-paper" key={set.exam.id}>
        <div className="section-head"><div><h3>{set.exam.title}</h3><p className="meta">{set.subject.name} / {set.chapter.name} / {set.section.name}</p></div><Badge>{maxScore(set)} 分</Badge></div>
        {set.exam.questions.map((q, i) => <details className="preview-question" key={q.id} open={i === 0}>
          <summary>第 {i + 1} 题 · {names[q.type]} · {q.points} 分</summary><QuestionBody q={q} />
          {optionsFor(q).map(o => <div className="inline-md" key={o.id}>{o.id}. <Markdown text={o.text} /></div>)}
          {q.parts.map(p => <div className="part" key={p.id}><strong>{p.id} · {p.points} 分</strong><Markdown text={p.prompt} /></div>)}
          {(q.answer || q.rubric) && <details><summary>查看参考答案与评分标准</summary><Markdown text={q.answer} /><Markdown text={q.rubric} /></details>}
        </details>)}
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
