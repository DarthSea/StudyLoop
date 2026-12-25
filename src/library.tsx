import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Archive, ArrowDownToLine, BookOpen, FilePlus, FileText, FolderTree, Pencil, Play, Plus, Search, Trash2, Upload } from 'lucide-react'
import { useApp } from './context'
import { archivedPaper, formatError, id, maxScore, now, snapshotOf, type Paper, type Scope, type State } from './model'
import { Badge, Empty, Modal, Notice } from './ui'
import { downloadJSON } from './export'
import { connected, inPanel } from './reviewProtocol'

type Level = 'subjects' | 'chapters' | 'sections' | 'papers'
const levels: Record<Level, string> = { subjects: '科目', chapters: '章节', sections: '小节', papers: '试卷' }
type Edit = { level: Level; item?: Scope; parentId?: string; action: 'change' | 'delete' }

function subjectOf(state: State, chapterId: string) {
  return state.chapters.find(c => c.id === chapterId)?.subjectId ?? ''
}

export function LibraryPage({ initialSubject = '', initialPaper }: { initialSubject?: string; initialPaper?: string | null }) {
  const { state, go, toast, apply } = useApp()
  const [subjectId, setSubject] = useState(initialSubject)
  const [chapterId, setChapter] = useState('')
  const [sectionId, setSection] = useState('')
  const [archived, setArchived] = useState(false)
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<Edit>()
  const [start, setStart] = useState<Paper>()
  const openedInitialPaper = useRef(false)
  useEffect(() => {
    if (!initialPaper || openedInitialPaper.current) return
    const paper = state.papers.find(p => p.id === initialPaper)
    if (!paper) return
    openedInitialPaper.current = true
    const ongoing = state.attempts.findLast(a => a.examId === paper.id && !a.submittedAt && !a.retryOf)
    if (ongoing) go('attempt/' + ongoing.id)
    else setStart(paper)
  }, [initialPaper, state.papers, state.attempts, go])
  const subjects = state.subjects.filter(x => archived || !x.archived)
  const subject = state.subjects.find(s => s.id === subjectId)
  const chapter = state.chapters.find(c => c.id === chapterId)
  const section = state.sections.find(s => s.id === sectionId)
  const chapters = state.chapters.filter(x => x.subjectId === subjectId && (archived || !x.archived))
  const sections = state.sections.filter(x => x.chapterId === chapterId && (archived || !x.archived))
  const papers = state.papers.filter(p => (archived || !archivedPaper(state, p)) && (!subjectId || p.subjectId === subjectId) && (!chapterId || p.chapterId === chapterId) && (!sectionId || p.sectionId === sectionId) && (p.title.toLowerCase().includes(query.toLowerCase()) || p.questions.some(q => q.tags.some(t => t.includes(query)))))
  const scope = (level: Level, item: Scope) => {
    const view = () => {
      if (level === 'subjects') { setSubject(item.id); setChapter(''); setSection('') }
      if (level === 'chapters') { setChapter(item.id); setSection('') }
      if (level === 'sections') setSection(item.id)
    }
    return <div className="tree-item" key={item.id}>
      <button className={`tree-label ${[subjectId, chapterId, sectionId].includes(item.id) ? 'selected' : ''}`} onClick={view}>
        {level === 'subjects' ? <BookOpen size={16} /> : <FolderTree size={15} />}<span>{item.name}</span>{item.archived && <Badge>归档</Badge>}
      </button>
      <button className="icon" aria-label={`管理 ${item.name}`} onClick={() => setEdit({ level, item, action: 'change' })}><Pencil size={14} /></button>
    </div>
  }
  const scopeAdd = (level: Level, parentId?: string) => <button className="tree-add" onClick={() => setEdit({ level, parentId, action: 'change' })}><Plus size={14} />新增{levels[level]}</button>
  return <>
    <div className="page-title"><div><h1>科目与试卷</h1></div>
      <div className="actions"><button className="btn" onClick={() => setEdit({ level: 'subjects', action: 'change' })}><Plus size={17} />新建科目</button>
      <button className="btn primary" onClick={() => go(`import${sectionId ? '?section=' + sectionId : ''}`)}><Upload size={16} />导入试卷</button></div></div>
    <div className="split library-layout">
      <aside className="card tree-panel">
        <div className="section-head"><h2>科目目录</h2></div>
        <button className={`tree-label ${!subjectId ? 'selected' : ''}`} onClick={() => { setSubject(''); setChapter(''); setSection('') }}><FolderTree size={17} />全部试卷</button>
        {subjects.map(s => <div key={s.id}>{scope('subjects', s)}
          {s.id === subjectId && <div className="tree-indent">{chapters.map(c => <div key={c.id}>{scope('chapters', c)}
            {c.id === chapterId && <div className="tree-indent">{sections.map(p => scope('sections', p))}{scopeAdd('sections', c.id)}</div>}
          </div>)}{scopeAdd('chapters', s.id)}</div>}
        </div>)}
        <label className="check-line"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />显示归档内容</label>
      </aside>
      <div className="flow">
        <section className="card">
          <div className="section-head wrap"><h2>{[subject?.name, chapter?.name, section?.name].filter(Boolean).join(' / ') || '全部试卷'}</h2>
            <button className="btn" onClick={() => go(`import?manual=1${sectionId ? '&section=' + sectionId : ''}`)}><FilePlus size={16} />手动建卷</button></div>
          <label className="search-field"><Search size={16} /><input aria-label="搜索试卷" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索试卷或知识点" /></label>
          {!papers.length && <Empty icon={<FileText size={24} />} title="这里还没有试卷" text="可以导入 AI 生成的试卷，或手动创建。" />}
          {!!papers.length && <div className="paper-list">{papers.map(paper => {
            const ongoing = state.attempts.findLast(a => a.examId === paper.id && !a.submittedAt && !a.retryOf)
            const row = snapshotOf(state, paper)
            return <div className="paper-row" key={paper.id}>
              <div className="paper-icon"><FileText size={19} /></div><div className="paper-description">
                <div className="paper-heading">
                  <strong>{paper.title}</strong>
                  {paper.demo && <Badge>示例题</Badge>}
                  {archivedPaper(state, paper) && <Badge>已归档</Badge>}
                </div>
                <div className="meta">{row.subject.name} · {row.section.name} · {paper.kind} · {paper.questions.length} 题 · {maxScore(row)} 分</div>
              </div><div className="actions">
                <button className="icon" title="下载题目 JSON" aria-label={`下载题目 ${paper.title}`} onClick={() => downloadJSON(`${paper.title}.json`, row)}><ArrowDownToLine size={17} /></button>
                <button className="icon" aria-label={`管理 ${paper.title}`} onClick={() => setEdit({ level: 'papers', item: { id: paper.id, name: paper.title, chapterId: paper.sectionId, archived: paper.archived }, action: 'change' })}><Pencil size={16} /></button>
                <button className="btn small" onClick={() => ongoing ? go('attempt/' + ongoing.id) : setStart(paper)}>{ongoing ? '继续作答' : '开始作答'}</button>
              </div>
            </div>
          })}</div>}
        </section>
      </div>
    </div>
    {start && <StartDialog paper={start} close={() => setStart(undefined)} />}
    {edit && <ScopeDialog edit={edit} close={() => setEdit(undefined)} setEdit={setEdit} done={(message) => { if (edit.action === 'delete') { setSubject(''); setChapter(''); setSection('') }; toast(message) }} apply={apply} />}
  </>
}

export function StartDialog({ paper, close }: { paper: Paper; close: () => void }) {
  const { state, apply, go } = useApp()
  const [mode, setMode] = useState<'practice' | 'exam'>('practice')
  const [syncOnExpiry,setSyncOnExpiry] = useState(true)
  const [minutes, setMinutes] = useState(paper.minutes ?? 30)
  const [failure, setFailure] = useState('')
  const [working, setWorking] = useState(false)
  async function start(e: FormEvent) {
    e.preventDefault()
    setWorking(true)
    const attemptId = id()
    try {
      const next = await apply(draft => {
        const ongoing = draft.attempts.findLast(a => a.examId === paper.id && !a.submittedAt && !a.retryOf)
        if (ongoing) return draft
        const current = draft.papers.find(p => p.id === paper.id)
        if (!current) throw new Error('该试卷已删除。')
        const snapshot = snapshotOf(draft, current)
        const startedAt = now()
        return { ...draft, attempts: [...draft.attempts, { id: attemptId, examId: paper.id, chatSource: current.chatSource, snapshot, mode, answers: {}, startedAt, updatedAt: startedAt,
          reviewOnExpiry:mode==='exam' && connected && paper.chatSource?.cloud ? syncOnExpiry : undefined,
          deadline: mode === 'exam' ? new Date(Date.now() + minutes * 60_000).toISOString() : undefined, elapsedMs: 0 }] }
      })
      const record = next.attempts.findLast(a => a.examId === paper.id && !a.submittedAt && !a.retryOf)
      close()
      go('attempt/' + (record?.id ?? attemptId))
    } catch (error) { setFailure(formatError(error)); setWorking(false) }
  }
  return <Modal title={paper.title} close={close}><form className="flow" onSubmit={start}>
    <p className="muted">{paper.questions.length} 道题 · {maxScore(snapshotOf(state, paper))} 分{paper.demo && ' · 示例题'}</p>
    <div className="mode-options">
      <label className={mode === 'practice' ? 'on' : ''}><input type="radio" name="mode" checked={mode === 'practice'} onChange={() => setMode('practice')} /><strong>练习模式</strong><small>随时离开，返回后继续作答。</small></label>
      <label className={mode === 'exam' ? 'on' : ''}><input type="radio" name="mode" checked={mode === 'exam'} onChange={() => setMode('exam')} /><strong>考试模式</strong><small>计时持续运行，到时自动交卷。</small></label>
    </div>
    {mode === 'exam' && <label className="field">考试时长（分钟）<input type="number" min={1} max={1440} required value={minutes} onChange={e => setMinutes(Number(e.target.value))} /></label>}
    {mode==='exam' && connected && paper.chatSource?.cloud && <label className="sync-consent">
      <input type="checkbox" checked={syncOnExpiry} onChange={e=>setSyncOnExpiry(e.target.checked)}/>
      <span>到时将答卷和手写图副本同步至私人题库<small>{inPanel?'若当前是来源对话且客户端支持，将自动请求批改。':'交卷后可复制批改请求，发回原聊天。'}</small></span>
    </label>}
    <Notice message={failure} kind="error" /><div className="actions end"><button type="button" className="btn" onClick={close}>返回</button><button className="btn primary" disabled={working}><Play size={16} />进入答题</button></div>
  </form></Modal>
}

function ScopeDialog({ edit, close, setEdit, apply, done }: { edit: Edit; close: () => void; setEdit: (edit: Edit) => void; apply: ReturnType<typeof useApp>['apply']; done: (message: string) => void }) {
  const { state, go } = useApp()
  const { item, level } = edit
  const [name, setName] = useState(item?.name ?? '')
  const [parent, setParent] = useState((level === 'chapters' ? item?.subjectId : item?.chapterId) ?? edit.parentId ?? '')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const parents = level === 'chapters' ? state.subjects : level === 'sections' ? state.chapters : level === 'papers' ? state.sections : []
  const modalName = edit.action === 'delete' ? '删除' + levels[level] : item ? '管理' + levels[level] : '新增' + levels[level]
  function update(draft: State, action: 'delete' | 'archive' | 'save') {
    const next = structuredClone(draft)
    const records = next[level] as (Scope | Paper)[]
    const existing = records.find(r => r.id === item?.id)
    if (item && !existing) throw new Error('该条目已经被删除。')
    if (action === 'delete') {
      if (level === 'subjects' && next.chapters.some(c => c.subjectId === item?.id) ||
          level === 'chapters' && next.sections.some(s => s.chapterId === item?.id) ||
          level === 'sections' && next.papers.some(p => p.sectionId === item?.id)) throw new Error('请先移动或删除此条目下的内容。')
      records.splice(records.indexOf(existing!), 1)
      return next
    }
    if (action === 'archive') { existing!.archived = !existing!.archived; return next }
    const title = name.trim()
    if (!title) throw new Error('名称不能为空。')
    if (level !== 'subjects' && !parents.some(p => p.id === parent)) throw new Error('请选择上一级。')
    if (level === 'papers') {
      const paper = existing as Paper
      const chapterId = next.sections.find(s => s.id === parent)?.chapterId
      if (!chapterId) throw new Error('目标小节已删除。')
      Object.assign(paper, { title, sectionId: parent, chapterId, subjectId: subjectOf(next, chapterId), updatedAt: now() })
    } else {
      const target = existing as Scope | undefined
      const scope = { id: item?.id ?? id(), name: title }
      if (level === 'chapters') {
        if (!next.subjects.some(s => s.id === parent)) throw new Error('目标科目已删除。')
        Object.assign(scope, { subjectId: parent })
        for (const paper of next.papers.filter(p => p.chapterId === item?.id)) paper.subjectId = parent
      }
      if (level === 'sections') {
        if (!next.chapters.some(s => s.id === parent)) throw new Error('目标章节已删除。')
        Object.assign(scope, { chapterId: parent })
        for (const paper of next.papers.filter(p => p.sectionId === item?.id)) Object.assign(paper, { chapterId: parent, subjectId: subjectOf(next, parent) })
      }
      if (target) Object.assign(target, scope)
      else records.push(scope)
    }
    return next
  }
  async function save(action: 'delete' | 'archive' | 'save') {
    setBusy(true); setFailure('')
    try {
      await apply(draft => update(draft, action))
      close()
      done(action === 'delete' ? '已删除条目，历史答卷仍可在成绩页面查看。' : '已保存。')
    } catch (error) { setFailure(formatError(error)); setBusy(false) }
  }
  return <Modal title={modalName} close={close}><form className="flow" onSubmit={e => { e.preventDefault(); void save(edit.action === 'delete' ? 'delete' : 'save') }}>
    {edit.action === 'delete' ? <p>确认删除「{item?.name}」？已经创建的答卷及批改历史仍可查看。</p> : <>
      <label className="field">名称<input required maxLength={160} value={name} onChange={e => setName(e.target.value)} /></label>
      {level !== 'subjects' && <label className="field">所属{level === 'chapters' ? '科目' : level === 'sections' ? '章节' : '小节'}
        <select required value={parent} onChange={e => setParent(e.target.value)}><option value="">请选择</option>{parents.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </label>}
      {item && <p className="muted">ID <code>{item.id}</code></p>}
    </>}
    <Notice message={failure} kind="error" />
    <div className="actions wrap">
      {item && edit.action === 'change' && <>
        {level === 'papers' && <button type="button" className="btn" onClick={() => go('import?edit=' + item.id)}><Pencil size={15} />编辑题目</button>}
        <button type="button" className="btn" disabled={busy} onClick={() => void save('archive')}><Archive size={15} />{item.archived ? '取消归档' : '归档'}</button>
        <button type="button" className="btn danger-text" onClick={() => { setFailure(''); setEdit({ ...edit, action: 'delete' }) }}><Trash2 size={15} />删除</button>
      </>}
      <div className="grow" /><button type="button" className="btn" onClick={close}>取消</button>
      <button className={`btn ${edit.action === 'delete' ? 'danger' : 'primary'}`} disabled={busy}>{edit.action === 'delete' ? '确认删除' : '保存'}</button>
    </div>
  </form></Modal>
}
