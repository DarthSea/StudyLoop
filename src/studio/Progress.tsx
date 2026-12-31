import {useMemo,type ReactNode} from 'react'
import {useApp} from '../context'
import {isAnswered,latestGrade,maxScore,sum,type Attempt,type Paper,type State} from '../model'
import {bindingTone} from './Volumes'
import './catalog.css'

type Reading={draft?:Attempt;record?:Attempt}
export const readPhase=(r?:Reading)=>r?.draft?'进行中':r?.record?'已交卷':'未开始'
export function useReadings(state:State){
 return useMemo(()=>{
  const map=new Map<string,Reading>()
  for(const a of state.attempts){
    if(a.retryOf)continue
    const entry=map.get(a.examId)??{}
    const field=a.submittedAt?'record':'draft'
    if(!entry[field]||entry[field]!.updatedAt<=a.updatedAt)entry[field]=a
    map.set(a.examId,entry)
  }
  return map
 },[state.attempts])
}
export function Meter({current,total,label,unit}:{current:number;total:number;label:string;unit:string}){
 return <div className="paper-amount">
  <div><span>{label}</span><b>{current} / {total} {unit}</b></div>
  <span className="room-track" aria-hidden="true"><i style={{width:(total?100*current/total:0)+'%'}}/></span>
 </div>
}
export function Score({value,paper}:{value:Reading;paper:Paper}){
 const {state}=useApp()
 const {draft,record}=value
 const grade=record&&latestGrade(state,record.id)
 if(draft)return <Meter label="作答进度" current={draft.snapshot.exam.questions.filter(q=>isAnswered(draft.answers[q.id])).length} total={draft.snapshot.exam.questions.length} unit="题"/>
 if(grade&&record)return <Meter label="最近成绩" current={sum(grade.results.map(g=>g.score))} total={maxScore(record.snapshot)} unit="分"/>
 if(record)return <Meter label="交卷时已答" current={record.snapshot.exam.questions.filter(q=>isAnswered(record.answers[q.id])).length} total={record.snapshot.exam.questions.length} unit="题"/>
 return <Meter label="作答进度" current={0} total={paper.questions.length} unit="题"/>
}
export function CatalogIntro({catalog,tools}:{catalog:Paper[];tools:ReactNode}){
 const {state,go}=useApp()
 const entries=useReadings(state)
 const active=catalog.flatMap(p=>entries.get(p.id)?.draft??[]).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
 const last=active[0]
 const recent=catalog.flatMap(p=>{
   const entry=entries.get(p.id)
   return entry?.record&&!entry.draft?[entry.record]:[]
 }).sort((a,b)=>b.submittedAt!.localeCompare(a.submittedAt!))
 const seen=recent.length
 const record=recent.find(a=>!latestGrade(state,a.id))??recent[0]
 const grade=record&&latestGrade(state,record.id)
 return <div className="catalog-intro">
   <section className="room-heading">
    <div className="catalog-line"><div><span className="section-index">STUDYLOOP　/　PRACTICE</span><h1>科目与试卷</h1></div>{tools}</div>
    <div className="bank-stat">{[[catalog.length,'全部试卷'],[active.length,'进行中'],[seen,'已交卷']].map(([value,label])=>
      <div key={label}><b>{value}</b><span>{label}</span></div>)}</div>
   </section>
   {last?<section className="catalog-resume" data-cloth={bindingTone(last.snapshot.subject,0)}>
     <div className="catalog-line"><span className="paper-phase">继续上次学习</span><small>{last.snapshot.subject.name}</small></div>
     <h2>{last.snapshot.exam.title}</h2>
     <Meter current={last.snapshot.exam.questions.filter(q=>isAnswered(last.answers[q.id])).length} total={last.snapshot.exam.questions.length} label={last.mode==='exam'?'考试进度':'练习进度'} unit="题"/>
     <button className="btn primary small" onClick={()=>go('attempt/'+last.id)}>继续答题</button>
    </section>:record?<section className="catalog-resume" data-cloth={bindingTone(record.snapshot.subject,0)}>
     <div className="catalog-line"><span className="paper-phase">{grade?'已批改':'待批改'}</span><small>{record.snapshot.subject.name}</small></div>
     <h2>{record.snapshot.exam.title}</h2>
     {grade?<Meter current={sum(grade.results.map(g=>g.score))} total={maxScore(record.snapshot)} label="最近成绩" unit="分"/>:<p className="meta">已交卷，可评分或导入批改结果。</p>}
     <button className="btn primary small" onClick={()=>go('results/'+record.id)}>{grade?'查看成绩':'前往批改'}</button>
    </section>:<section className="catalog-resume"><span className="section-index">新练习</span><h2>从一道题开始</h2><p className="meta">选择下方科目，或手动录入一份新试卷。</p><button className="btn small" onClick={()=>go('import?manual=1')}>手动录题</button></section>}
  </div>
}
