import { useLayoutEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { ArrowDownToLine, ChevronRight, NotebookPen, Search } from 'lucide-react'
import { learningRows, type Row } from './analytics'
import { allFilters, formatDate, latestGrade, names } from './model'
import { useApp } from './context'
import { FilterBar } from './dashboard'
import {bindingTone} from './studio/Volumes'
import { FilterTray,Cover } from './design/Shelf'
import { Badge, Empty } from './ui'

export const initialBook=()=>({
  filter:allFilters, search:'', open:{} as Record<string,boolean>,
  current:undefined as {attemptId:string; questions:string[]}|undefined,
})
type Book=ReturnType<typeof initialBook>

function groups(rows:Row[], key:(row:Row)=>string) {
  const map=new Map<string,Row[]>()
  for(const row of rows) {
    const id=key(row)
    const list=map.get(id)
    if(list) list.push(row)
    else map.set(id,[row])
  }
  return [...map.values()]
}
const pending=(r:Row)=>r.status==='待订正' || r.status==='多次出错'
const tags=({q,result}:Row)=>[...new Set([...q.tags,...(result?.weakTags ?? []),...(result?.errorTypes ?? [])])]

export function WrongsPage({book,setBook}:{book:Book;setBook:Dispatch<SetStateAction<Book>>}) {
  const {state,go}=useApp()
  const {filter,search,open,current}=book
  const anchor=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    if(!anchor.current)return
    const node=anchor.current
    const frame=requestAnimationFrame(()=>node.scrollIntoView({block:'nearest'}))
    return ()=>cancelAnimationFrame(frame)
  },[])

  const query=search.trim().toLocaleLowerCase()
  const rows=learningRows(state,filter).filter(row=>{
    if(!row.wrong)return false
    if(!query)return true
    const {subject,chapter,section,exam}=row.attempt.snapshot
    return [subject.name,chapter.name,section.name,exam.title,row.q.prompt,...tags(row)]
      .some(s=>s.toLocaleLowerCase().includes(query))
  }).sort((a,b)=>Date.parse(b.attempt.submittedAt!)-Date.parse(a.attempt.submittedAt!))
  const sessions=groups(rows,r=>r.attempt.id)
  const subjects=groups(rows,r=>r.attempt.snapshot.subject.id)
  const active=Boolean(query || Object.values(filter).some(Boolean))

  // Number all sittings, including full marks, before applying any notebook filters.
  const counts=new Map<string,number>()
  const ordinal=new Map<string,number>()
  for(const attempt of state.attempts.filter(a=>a.submittedAt).sort((a,b)=>Date.parse(a.submittedAt!)-Date.parse(b.submittedAt!))){
    const key=attempt.snapshot.subject.id+'/'+attempt.examId
    const number=(counts.get(key) ?? 0)+1
    counts.set(key,number); ordinal.set(attempt.id,number)
  }
  const isOpen=(key:string,defaultOpen=true)=>open[key] ?? defaultOpen
  const toggle=(key:string,expanded:boolean)=>setBook(prev=>({...prev,open:{...prev.open,[key]:!expanded}}))
  const update=(changes:Partial<Book>)=>setBook(prev=>({...prev,...changes,current:undefined,open:{}}))
  const sessionKey=(r:Row)=>'attempt/'+r.attempt.id
  const subjectKey=(r:Row)=>'subject/'+r.attempt.snapshot.subject.id
  const chapterKey=(r:Row)=>subjectKey(r)+'/'+r.attempt.snapshot.chapter.id
  const expandedAll=sessions.every(([r])=>isOpen(subjectKey(r)) && isOpen(chapterKey(r)) && isOpen(sessionKey(r),sessions.length===1))
  function expandAll(){
    const changes={...open}
    for(const [row] of sessions){
      changes[subjectKey(row)]=true
      changes[chapterKey(row)]=true
      changes[sessionKey(row)]=!expandedAll
    }
    setBook({...book,open:changes})
  }
  function review(items:Row[],row:Row){
    const {attempt,q}=row
    const grade=latestGrade(state,attempt.id)
    if(!grade)return
    setBook({...book,open:{...open,[sessionKey(row)]:true},current:{attemptId:attempt.id,questions:items.map(r=>r.q.id)}})
    go('review/'+attempt.id+'/'+q.id+'?grading='+grade.gradingId+'&scope='+(active?'matches':'wrong'))
  }
  function sitting(items:Row[]){
    const first=items[0], {attempt}=first, {exam,section}=attempt.snapshot
    const key=sessionKey(first)
    const expanded=isOpen(key,sessions.length===1)
    const left=items.filter(pending)
    const number=ordinal.get(attempt.id)
    const time=attempt.submittedAt!
    const day=new Date(time)
    const date=(day.getFullYear()===new Date().getFullYear()?'':day.getFullYear()+' 年 ')+formatDate(time)
    return <div key={key} className="book-sitting" data-attempt={attempt.id} ref={current?.attemptId===attempt.id?anchor:undefined}>
      <div className="book-summary">
        <button className="book-trigger" aria-expanded={expanded} onClick={()=>toggle(key,expanded)}>
          <ChevronRight size={16}/><span className="book-title"><strong>{exam.title}</strong>
            <span className="meta">{section.name} · {attempt.mode==='exam'?'考试':'练习'} · 第 {number} 次 · <time dateTime={time}>{date}</time></span>
          </span>
          <span className="book-count">{items.length} 道错题 <span className={left.length?'pending':'complete'}>{left.length?left.length+' 道待订正':'已全部订正'}</span></span>
        </button>
        <button className="btn small" onClick={()=>review(items,left[0] ?? first)}>{left.length ? left.length===items.length?'开始订正':'继续订正' : '回顾错题'}</button>
      </div>
      {expanded && <div className="book-items">{items.map(row=>{
        const {q,result,status,times}=row
        const n=exam.questions.findIndex(item=>item.id===q.id)+1
        return <div className="paper-row book-question" key={q.id}>
          <div className="paper-description">
            <strong>第 {n} 题 <span className="meta">{names[q.type]} · {q.difficulty}</span></strong>
            <p className="book-prompt" title={q.prompt}>{q.prompt.replace(/^#+\s*/, '')}</p>
            <div className="badges">{tags(row).map(t=><Badge key={t}>{t}</Badge>)}{times>1 && <Badge tone="rose">失分 {times} 次</Badge>}</div>
          </div>
          <Badge tone={pending(row)?'amber':'teal'}>{status}</Badge>
          <strong className="book-score">{result?.score}/{q.points}</strong>
          <button className="text-button" onClick={()=>review(items,row)}>查看订正</button>
        </div>
      })}</div>}
    </div>
  }
  return <>
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　REVIEW</span><h1>错题本</h1><p>{subjects.length} 个科目 · {sessions.length} 场作答 · {rows.length} 道错题</p></div>
      <button className="btn" onClick={()=>go('batch?mode=wrong')}><ArrowDownToLine size={16}/>导出错题</button></div>
    <section className="card flow book-filter" aria-label="错题筛选">
      <div className="book-lookup">
        <label><Search size={16}/><input type="search" aria-label="搜索错题" placeholder="搜索试卷、题干或知识点" value={search} onChange={e=>update({search:e.target.value})}/></label>
        {active && <button className="text-button" onClick={()=>setBook(initialBook())}>重置筛选</button>}
        {rows.length>0 && <button className="text-button" onClick={expandAll}>{expandedAll?'收起全部场次':'展开全部场次'}</button>}
      </div>
      <FilterTray filter={filter}><FilterBar value={filter} change={filter=>update({filter})} detail/></FilterTray>
    </section>
    {!rows.length && <Empty icon={<NotebookPen size={22}/>} title="暂无符合条件的错题" text={active?'试试其他关键词或筛选条件。':'批改后未得满分的题目会自动收录到这里。'}/>}
    {subjects.map(subjectRows=>{
      const first=subjectRows[0], key=subjectKey(first), expanded=isOpen(key)
      const chapters=groups(subjectRows,r=>r.attempt.snapshot.chapter.id)
      return <section key={key} data-cloth={bindingTone(first.attempt.snapshot.subject,0)} className="card book-subject">
        <h2><button className="book-trigger" aria-expanded={expanded} onClick={()=>toggle(key,expanded)}>
          <ChevronRight size={17}/><Cover subject={first.attempt.snapshot.subject.id}/><strong>{first.attempt.snapshot.subject.name}</strong>
          <span className="meta">{chapters.length} 章 · {subjectRows.length} 题</span>
        </button></h2>
        {expanded && chapters.map(chapterRows=>{
          const row=chapterRows[0], k=chapterKey(row), shown=isOpen(k)
          const attempts=groups(chapterRows,r=>r.attempt.id)
          return <section className="book-chapter" key={k}>
            <h3><button className="book-trigger" aria-expanded={shown} onClick={()=>toggle(k,shown)}>
              <ChevronRight size={15}/><strong>{row.attempt.snapshot.chapter.name}</strong>
              <span className="meta">{attempts.length} 场 · {chapterRows.length} 题</span>
            </button></h3>
            {shown && attempts.map(sitting)}
          </section>
        })}
      </section>
    })}
  </>
}
