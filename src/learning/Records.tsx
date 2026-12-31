import {SlidingRange} from '../studio/SlidingRange'
import {useState,useEffect,useMemo} from 'react'
import {z} from 'zod'
import {Archive,History,RefreshCw,ArrowRight,CalendarClock,ChevronRight,BookMarked,BookOpenText,PanelTopOpen,MessageCircle,CheckCircle2,FileCheck2,ExternalLink,FileJson} from 'lucide-react'
import {useApp} from '../context'
import {formatDate,latestGrade,maxScore,sum,type Attempt} from '../model'
import {names} from '../model'
import {ReviewStatus,SourceLabel} from '../review'
import {Markdown} from '../ui'
import {Hero,Dialog,Jacket} from './Common'
import {getTasks,service} from './client'
import {type Task} from './plan'
import {day,dayLabel,gradeType,resumePool,reviewQueue,shorten,type Miss,type Entry} from './history'
import {relayRecord,type RelayRecord} from './handoff'
import {Revisit} from './Revisit'
import {Relay} from './Relay'
import './records.css'

function Grading({a,close}:{a:Attempt;close:()=>void}){
  const {state,go}=useApp()
  const {subject,chapter,exam}=a.snapshot,grade=latestGrade(state,a.id)
  const versions=state.grades.filter(g=>g.attemptId===a.id)
  const to=(tab:string)=>go('results/'+a.id+'?tab='+tab)
  return <Dialog title={grade?'批改归档':'核对答卷与批改'} close={close} size="wide">
    <div className="stack">
      <div className="inline-intro"><Jacket subject={subject.id} name={subject.name}/><div><strong>{exam.title}</strong>
        <p>{subject.name} · {chapter.name} · {formatDate(a.submittedAt!)}</p></div><span className={'pill '+(grade?'green':a.delivery?.phase==='failed'?'error':'amber')}>{gradeType(state,a)}</span></div>
      <div className="soft grade-meta">
        <p>答卷编号　{a.id}</p><p>批改编号　{grade?.gradingId??a.delivery?.gradingId??'尚未生成'}</p>
        <SourceLabel attempt={a}/>
      </div>
      {grade?<><div className="title-row"><h3>最近批改 · {grade.gradedBy}</h3><strong>{sum(grade.results.map(r=>r.score))} / {maxScore(a.snapshot)} 分</strong></div>
        <small>{formatDate(grade.importedAt)} 归档 · 共 {versions.length} 个批改版本</small>
        {grade.advice&&<Markdown text={grade.advice}/>}
        <div className="feedback-list">{grade.results.filter(r=>r.score<(exam.questions.find(q=>q.id===r.questionId)?.points??0)).slice(0,4).map(r=>{
          const idx=exam.questions.findIndex(q=>q.id===r.questionId),q=exam.questions[idx]
          return <div key={q.id} className="summary-row">
            <div className="title-row"><strong>第 {idx+1} 题 · {r.score} / {q.points} 分</strong>
              <button className="text-link" onClick={()=>go('review/'+a.id+'/'+q.id+'?grading='+grade.gradingId)}>回看原题<ChevronRight size={15}/></button></div>
            <Markdown text={shorten(r.deductions||r.explanation||q.prompt,170)}/>
          </div>
        })}</div>
        <button className="btn primary" onClick={()=>go('results/'+a.id+'?grading='+grade.gradingId)}><FileCheck2 size={16}/>全部评分与历次批改</button></>:
        <><p className="caption">{a.chatSource?.cloud||a.delivery?'网页不会代发聊天消息。同步答卷后，复制请求并在来源聊天中交给 @StudyLoop。收到匹配回执后，成绩会归入这份答卷。':'本机试卷可导出答卷交给学习对话，收到 GradingResult 后在这里导入，或手动评分。'}</p>
          <ReviewStatus attempt={a} onManual={()=>to('manual')}/></>}
      <div className="bar right">
        <button className="btn" onClick={()=>go('attempt/'+a.id)}>查看与导出答卷</button>
        {!grade&&<button className="btn" onClick={()=>go('results/'+a.id)}>前往批改</button>}
        <button className="btn" onClick={()=>to('import')}><FileJson size={16}/>导入批改</button></div>
    </div>
  </Dialog>
}
function MissRow({m,onRetry}:{m:Miss;onRetry:()=>void}){
  const {go}=useApp(),{attempt:a,q}=m,{subject,chapter,exam}=a.snapshot
  return <article className="miss-row">
    <div className="detail"><span className={'pill '+(m.due<=day()?'amber':'green')} title={m.due}>{dayLabel(m.due)}复习</span>{subject.name} · {chapter.name} · 第 {m.index+1} 题</div>
    <Markdown className="miss-prompt" text={shorten(q.prompt.trim().split('\n')[0].replace(/^#+\s+/,''),180)}/>
    <small>{shorten(exam.title,54)} · {names[q.type]} · 原得分 {m.result!.score} / {q.points}</small>
    {m.previous?.reflection&&<p className="memo">我的提醒　{shorten(m.previous.reflection,180)}</p>}
    <div className="title-row"><div className="bar"><small>错 {m.count} 次 · 复习 {m.reviews.length} 次</small>
      {q.citations?.map((c,i)=><button key={i} className="text-link" title={c.title} onClick={()=>go('materials/'+c.id+'/'+c.position)}><BookMarked size={14}/>回看资料{q.citations!.length>1?' '+(i+1):''}</button>)}
      <button className="text-link" onClick={()=>go('review/'+a.id+'/'+q.id+'?grading='+m.gradeId)}>订正记录</button></div>
      <button className="btn" onClick={onRetry}>{m.due<=day()?'重做此题':'提前复习'}<ArrowRight size={14}/></button></div>
  </article>
}
export default function Records({sync}:{sync:()=>Promise<void>}){
  const {state,go}=useApp()
  const [grading,grade]=useState(''),[relay,share]=useState<Entry|'history'>(),[miss,retry]=useState<Miss>()
  const [target,pick]=useState(''),[dueOnly,filter]=useState(false),[pendingOnly,toggle]=useState(false)
  const [tasks,plans]=useState<Task[]>([]),[stored,save]=useState<RelayRecord[]>([])
  const [limit,more]=useState(5),[show,extend]=useState(6),[loading,wait]=useState(false)
  const [issue,warn]=useState(''),[stamp,stampDay]=useState(()=>day())
  async function refresh(check:boolean){
    warn('');wait(true)
    try{
      const [p,h,receipt]=await Promise.allSettled([getTasks(),service('handoffs','list',{},z.object({items:z.array(relayRecord)})),check?sync():Promise.resolve()])
      if(p.status==='fulfilled')plans(p.value)
      if(h.status==='fulfilled')save(h.value.items)
      if(p.status==='rejected'||h.status==='rejected'||receipt.status==='rejected')warn('部分学习记录暂未同步，请稍后重试。')
    }finally{wait(false)}
  }
  useEffect(()=>{
    void refresh(false)
    const tick=setInterval(()=>stampDay(day()),60000)
    return ()=>clearInterval(tick)
  },[])
  const archived=useMemo(()=>state.attempts.filter(a=>!!a.submittedAt).sort((a,b)=>b.submittedAt!.localeCompare(a.submittedAt!)),[state.attempts])
  const selected=archived.find(a=>a.id===grading)
  const pending=archived.filter(a=>!latestGrade(state,a.id)),entries=pendingOnly?pending:archived
  const errors=useMemo(()=>reviewQueue(state),[state,stamp]),due=errors.filter(m=>m.due<=stamp),shown=dueOnly?due:errors
  const pool=useMemo(()=>resumePool(state,tasks),[state,tasks])
  const entry=pool.find(t=>t.id===target)??pool[0]
  return <div className="learning"><div className="lab">
    <Hero tag="练习 · 批改 · 复习" title="学习记录" summary={pending.length+' 份答卷待批改，今天复习 '+due.length+' 道错题。'}>
      <button className="btn primary" onClick={()=>due.length?retry(due[0]):go('library')}>{due.length?<><RefreshCw size={16}/>开始复习</>:<><BookOpenText size={16}/>去题库练习</>}</button>
    </Hero>
    <div className="record-grid">
      <div className="record-column">
        <section className="card archive-card">
          <div className="title-row"><h2><Archive size={19}/>批改归档</h2>
            <SlidingRange label="批改范围" current={Number(pendingOnly)} choose={i=>toggle(!!i)} items={['全部 '+archived.length,'待批改 '+pending.length]} panelId="result-rows" rows=".archive-row"/></div>
          <div className="title-row caption"><span>按答卷和批改编号核对，保留历次评分。</span>
            <button className="text-link" disabled={loading} onClick={()=>refresh(true)}><RefreshCw size={14}/>{loading?'正在刷新':'同步批改'}</button></div>
          <div id="result-rows" role="tabpanel" aria-label={pendingOnly?'待批改':'全部答卷'}>{entries.slice(0,limit).map(a=>{
            const {subject,exam}=a.snapshot,g=latestGrade(state,a.id)
            return <div className="archive-row" key={a.id}>
              <Jacket subject={subject.id} name={subject.name}/><div className="attempt-name"><b>{exam.title}</b><small>{subject.name} · {formatDate(a.submittedAt!)}</small></div>
              <div className="grade-score">{g&&<b>{sum(g.results.map(r=>r.score))} / {maxScore(a.snapshot)}</b>}<small>{gradeType(state,a)}</small></div>
              <button className={'btn '+(g?'':'subtle')} onClick={()=>grade(a.id)}>{g?'查看批改':'处理批改'}<ChevronRight size={15}/></button>
            </div>
          })}
          {!entries.length&&<div className="empty"><FileCheck2 size={28}/><p>{pendingOnly?'没有待批改的答卷。':'交卷后，从这里跟进批改和评分。'}</p></div>}
          </div>{entries.length>limit&&<button className="text-link show-more" onClick={()=>more(limit+12)}>查看更多答卷</button>}
        </section>
        <section className="card review-card"><div className="title-row"><h2><CalendarClock size={20}/>错题复习</h2>
          <SlidingRange label="复习范围" current={Number(dueOnly)} choose={i=>filter(!!i)} items={['全部 '+errors.length,'到期 '+due.length]} panelId="miss-rows" rows=".miss-row"/></div>
          <p className="caption">按到期日和出错次数排序。连续答对后，依次间隔 1、3、7、14 天复习。答错留在今天。</p>
          <div id="miss-rows" role="tabpanel" aria-label={dueOnly?'到期错题':'全部错题'}>{shown.slice(0,show).map(m=><MissRow key={m.key} m={m} onRetry={()=>retry(m)}/>)}
          {!shown.length&&<div className="empty"><CheckCircle2 size={28}/><p>{errors.length?'今天的错题已经复习完了。':'最近一次批改中未得满分的题目会出现在这里。'}</p></div>}
          </div>{shown.length>show&&<button className="text-link show-more" onClick={()=>extend(show+12)}>查看更多错题</button>}
        </section>
      </div>
      <aside className="card relay-card"><div className="title-row"><h2><History size={20}/>进度接力</h2>
        <button className="text-link" onClick={()=>share('history')}>已保存的接力 {stored.length}</button></div>
        <p className="caption">继续本机练习，或选一项任务生成接力摘要。</p>
        {issue&&<p className="error">{issue}</p>}
        {entry?<div className="stack">
          <label className="field">当前练习或任务<select aria-label="当前练习或任务" value={entry.id} onChange={e=>pick(e.target.value)}>
            {pool.map(t=><option key={t.id} value={t.id}>{t.attempt?'练习':'任务'} · {t.title}</option>)}</select></label>
          <div className="relay-cover soft"><div className="cover-slot">{entry.subject?<Jacket large subject={entry.subject} name={entry.name}/>:<BookOpenText size={40}/>}</div>
            <div><b>{entry.name}</b><p>{entry.chapter}</p><small>{entry.attempt?.snapshot.exam.title??entry.task?.fields.examTitle??entry.title}</small></div></div>
          <div><div className="title-row"><b>{entry.count?'已动笔 '+entry.done+' / '+entry.count+' 题':'尚未开始'}</b>
            <small>{entry.task?(entry.task.fields.due<stamp?'已到期':dayLabel(entry.task.fields.due)+'到期'):entry.attempt?formatDate(entry.attempt.updatedAt)+' 保存':''}</small></div>
            {!!entry.count&&<progress aria-label="试卷进度" max={entry.count} value={entry.done}/>}</div>
          <div className="next-question"><small><BookOpenText size={15}/>接下来</small><Markdown text={entry.next}/></div>
          <div className="relay-actions"><button className="btn primary" onClick={()=>share(entry)}><PanelTopOpen size={16}/>预览接力摘要</button>
            <button className="btn" onClick={()=>go(entry.route)}>{entry.attempt?'继续练习':'打开任务'}<ArrowRight size={15}/></button></div>
          {entry.url&&<a className="text-link" href={entry.url} rel="noopener noreferrer" target="_blank"><MessageCircle size={15}/>打开来源聊天<ExternalLink size={14}/></a>}
        </div>:<div className="empty"><BookOpenText size={32}/><p>{loading?'正在读取任务…':'暂无进行中的练习或任务。'}</p>
          <button className="text-link" onClick={()=>go('tasks')}>安排学习任务<ChevronRight size={15}/></button></div>}
      </aside>
    </div>
    {selected&&<Grading a={selected} close={()=>grade('')}/>}
    {relay&&<Relay entry={relay==='history'?undefined:relay} close={()=>share(undefined)} stored={stored} added={r=>save([r,...stored.filter(x=>x.id!==r.id)])}
      revoked={id=>save(stored.filter(x=>x.id!==id))}/>}
    {miss&&<Revisit item={miss} close={()=>retry(undefined)}/>}
  </div></div>
}
