import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Archive, Pencil, Play, Plus, Trash2, Upload, Network } from 'lucide-react'
import { useApp } from './context'
import { archivedPaper, formatError, id, maxScore, now, snapshotOf, type Paper, type Scope, type State } from './model'
import { Badge, Modal, Notice } from './ui'
import { downloadJSON } from './export'
import { connected, directAi, inPanel, onSite } from './reviewProtocol'
import { PaperTools } from './design/PaperTools'
import {Edition,bindingTone} from './studio/Volumes'
import {CatalogIntro,readPhase,Score,useReadings} from './studio/Progress'
import {latestGrade} from './model'

import { CourseTree } from './design/CourseTree'
import { PaperSearch } from './design/PaperSearch'
import { RadioChoice, TickMark } from './design/Choices'
import './design/library.css'
import { Bookcase } from './design/Bookcase'

type Level = 'subjects' | 'chapters' | 'sections' | 'papers'
const levels: Record<Level, string> = { subjects: '科目', chapters: '章节', sections: '小节', papers: '试卷' }
type Edit = { level: Level; item?: Scope; parentId?: string; action: 'change' | 'delete' }

function subjectOf(state: State, chapterId: string) {
  return state.chapters.find(c => c.id === chapterId)?.subjectId ?? ''
}

export function LibraryPage({ initialSubject = '', initialPaper, focusPaper }: { focusPaper?: string | null; initialSubject?: string; initialPaper?: string | null }) {
  const { state, go, toast, apply } = useApp()
  const [subjectId, setSubject] = useState(initialSubject)
  const [chapterId, setChapter] = useState('')
  const [sectionId, setSection] = useState('')
  const [archived, setArchived] = useState(false)
  const [edit, setEdit] = useState<Edit>()
  const [start, setStart] = useState<Paper>()
  const openedInitialPaper = useRef(false)
  useEffect(() => {
    if (openedInitialPaper.current) return
    if (focusPaper) {
      const row = document.getElementById('paper-' + focusPaper)
      if (row) {
        openedInitialPaper.current = true
        row.focus({ preventScroll:true })
        row.scrollIntoView({ block:'center' })
      }
      return
    }
    if (!initialPaper) return
    const paper = state.papers.find(p => p.id === initialPaper)
    // A hosted deep link can render before the cloud import reaches IndexedDB.
    if (!paper) return
    openedInitialPaper.current = true
    const ongoing = state.attempts.findLast(a => a.examId === paper.id && !a.submittedAt && !a.retryOf)
    if (ongoing) go('attempt/' + ongoing.id)
    else setStart(paper)
  }, [initialPaper, focusPaper, state.papers, state.attempts, go])
  const targetMissing = !!(initialPaper || focusPaper) && !state.papers.some(p=>p.id===(initialPaper || focusPaper))
  const subjects=state.subjects.filter(s=>archived||!s.archived)
  const subject=subjects.find(s=>s.id===subjectId)
  const chapter=subject&&state.chapters.find(c=>c.id===chapterId&&c.subjectId===subject.id&&(archived||!c.archived))
  const section=chapter&&state.sections.find(p=>p.id===sectionId&&p.chapterId===chapter.id&&(archived||!p.archived))
  const selection=[subject,chapter,section].filter(Boolean) as Scope[]
  const select=(path:Scope[])=>{
    setSubject(path[0]?.id??'')
    setChapter(path[1]?.id??'')
    setSection(path[2]?.id??'')
  }
  const catalog=useMemo(()=>state.papers.filter(p=>archived||!archivedPaper(state,p)),[state,archived])
  const readings=useReadings(state)
  const volumes=useMemo(()=>{
    const counts=new Map(state.subjects.map((subject,ordinal)=>[subject.id,{subject,ordinal,papers:0,chapters:0}]))
    for(const p of catalog){
      const item=counts.get(p.subjectId)
      if(item)item.papers++
    }
    for(const c of state.chapters){
      const item=counts.get(c.subjectId)
      if(item&&(archived||!c.archived))item.chapters++
    }
    return [...counts.values()].filter(row=>archived||!row.subject.archived)
  },[state.subjects,state.chapters,archived,catalog])
  // Clear stale levels after an archive or a move, without altering any records.
  useEffect(()=>{
    if(subjectId&&!subject&&state.subjects.some(s=>s.id===subjectId&&s.archived))setSubject('')
    if(chapterId&&!chapter)setChapter('')
    if(sectionId&&!section)setSection('')
  },[subjectId,chapterId,sectionId,subject,chapter,section,state.subjects])
  return <>
    <CatalogIntro catalog={catalog} tools={
      <div className="actions">
      {onSite&&<button className="btn" onClick={()=>go(archived?'atlas':['atlas',...selection.map(s=>s.id)].join('/'))}><Network size={17}/>知识图谱</button>}
      <button className="btn" onClick={() => setEdit({ level: 'subjects', action: 'change' })}><Plus size={17} />新建科目</button>
      {directAi && <button className="btn" onClick={() => go('import?tab=ai'+(section?'&section='+section.id:''))}>AI 出题与拍题</button>}
      <button className="btn primary" onClick={() => go(`import${section ? '?section=' + section.id : ''}`)}><Upload size={16} />导入试卷</button></div>}/>
    {targetMissing && <Notice message="本机题库暂未找到这份试卷。请检查试卷链接或等待同步完成。"/>}
    <div className="split library-layout">
      <CourseTree subjects={subjects} selection={selection} select={select} archived={archived} toggle={setArchived}
        edit={(level,item)=>setEdit({level,item,action:'change'})}
        add={(level,parentId)=>setEdit({level,parentId,action:'change'})}/>
      <div className="flow course-shelf">
        <Bookcase items={volumes} selected={subject?.id??''} choose={id=>select(subjects.filter(s=>s.id===id))}
          add={()=>setEdit({level:'subjects',action:'change'})}/>
        <PaperSearch selection={selection} select={select} archived={archived} catalog={catalog}
          create={()=>go('import?manual=1'+(section?'&section='+section.id:''))}>
          {paper=>{
            const reading = readings.get(paper.id)??{}
            const {draft:ongoing,record}=reading
            const graded=!ongoing&&record&&latestGrade(state,record.id)
            const phase=graded?'已批改':record&&!ongoing?'待批改':readPhase(reading)
            const row = snapshotOf(state, paper)
            return <>
              <div className="paper-description" data-cloth={bindingTone(row.subject,0)}>
                <div className="catalog-line"><span className="paper-subject">{row.subject.name}</span>
                  <span className="paper-phase" data-phase={phase}>{phase}</span></div>
                <div className="paper-heading">
                  <strong>{paper.title}</strong>
                  {paper.demo && <Badge>示例题</Badge>}
                  {archivedPaper(state, paper) && <Badge>已归档</Badge>}
                </div>
                <div className="meta">{row.chapter.name} · {row.section.name}</div>
                <div className="paper-kinds"><b>{paper.kind}</b>{paper.questions.length} 题 · {maxScore(row)} 分{paper.minutes?' · '+paper.minutes+' 分钟':''}</div>
                <Score value={reading} paper={paper}/>
              </div><div className="actions">
                <PaperTools name={paper.title} download={()=>downloadJSON(paper.title+'.json', row)}
                  edit={()=>setEdit({level:'papers',item:{id:paper.id,name:paper.title,chapterId:paper.sectionId,archived:paper.archived},action:'change'})}/>
                {record&&<button className="text-button paper-history" onClick={()=>go('results/'+record.id)}>{latestGrade(state,record.id)?'查看成绩':'前往批改'}</button>}
                <button className={'btn small'+(ongoing?' primary':'')} onClick={() => ongoing ? go('attempt/' + ongoing.id) : setStart(paper)}>{ongoing ? '继续作答' : record ? '重新练习' : '开始作答'}</button>
              </div>
            </>
          }}
        </PaperSearch>
      </div>
    </div>
    {start && <StartDialog paper={start} close={() => setStart(undefined)} />}
    {edit && <ScopeDialog edit={edit} close={() => setEdit(undefined)} setEdit={setEdit} done={(message) => { if (edit.action === 'delete') { setSubject(''); setChapter(''); setSection('') }; toast(message) }} apply={apply} />}
  </>
}

export function StartDialog({ paper, close, taskLink }: { paper: Paper; close: () => void; taskLink?:string }) {
  const { state, apply, go } = useApp()
  const [mode, setMode] = useState<'practice' | 'exam'>('practice')
  const [syncOnExpiry,setSyncOnExpiry] = useState(true)
  const [minutes, setMinutes] = useState(paper.minutes ?? 30)
  const [failure, setFailure] = useState('')
  const [working, setWorking] = useState(false)
  async function start(e: FormEvent) {
    e.preventDefault()
    if (working) return
    setWorking(true)
    const attemptId = id()
    try {
      const next = await apply(draft => {
        const ongoing = draft.attempts.findLast(a => a.examId === paper.id && !a.submittedAt && !a.retryOf)
          if (ongoing) {
            if(!taskLink||taskLink===ongoing.taskLink)return draft
            if(ongoing.taskLink)throw new Error('已有其他任务的草稿，请先完成那份练习。')
            return {...draft,attempts:draft.attempts.map(a=>a===ongoing?{...a,taskLink}:a)}
          }
        const current = draft.papers.find(p => p.id === paper.id)
        if (!current) throw new Error('该试卷已删除。')
        const snapshot = snapshotOf(draft, current)
        const startedAt = now()
        return { ...draft, attempts: [...draft.attempts, { id: attemptId, examId: paper.id, chatSource: current.chatSource, snapshot, mode, answers: {}, startedAt, updatedAt: startedAt, taskLink,
          ...(mode==='practice'?{hintLog:{}}:{}),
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
    <div className="ux mode-options u433-rg exam-options" role="radiogroup" aria-label="作答模式">
      <RadioChoice name="mode" checked={mode==='practice'} change={()=>setMode('practice')}><strong>练习模式</strong><small>可随时继续。分级提示不扣分。</small></RadioChoice>
      <RadioChoice name="mode" checked={mode==='exam'} change={()=>setMode('exam')}><strong>考试模式</strong><small>禁用提示。计时结束自动交卷。</small></RadioChoice>
    </div>
    {mode === 'exam' && <label className="field">考试时长（分钟）<input type="number" min={1} max={1440} required value={minutes} onChange={e => setMinutes(Number(e.target.value))} /></label>}
    {mode==='exam' && connected && paper.chatSource?.cloud && <TickMark checked={syncOnExpiry} change={setSyncOnExpiry}>
      <span>到时将答卷和手写图副本同步至私人题库<small>{inPanel?'若当前是来源对话且客户端支持，将自动请求批改。':'交卷后可复制批改请求，发回原聊天。'}</small></span>
    </TickMark>}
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
      <div className={level==='subjects'?'jacket-draft':'field-edit'}>
        {level==='subjects'&&<Edition subject={{id:item?.id??'new',name:name.trim()||'科目名称'}}
          ordinal={item?state.subjects.findIndex(s=>s.id===item.id):state.subjects.length}/>}
        <label className="field">名称<input required maxLength={160} value={name} onChange={e => setName(e.target.value)}/></label>
      </div>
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
