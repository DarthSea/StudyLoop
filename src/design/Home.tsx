import {lazy,Suspense,useMemo,useState} from 'react'
import {ArrowRight,BookOpen,CalendarDays,Check,ChevronDown,ChevronLeft,ChevronRight,ChartSpline,Clock3,CircleCheck,NotebookPen,RotateCcw,Target,Upload,Layers,FileCheck2,PenLine,X,Info} from 'lucide-react'
import {learningRows,summarize,withinDays,type Row} from '../analytics'
import {useApp} from '../context'
import {allFilters,archivedPaper,isAnswered,latestGrade,formatDate,type Attempt,type Paper} from '../model'
import {daysFrom,dayKey,emptyScope,periods,subjectsFor} from './subjects'
import {Landscape} from './Landscape'
import {ScoreTrend} from '../dashboard'
import {Scope} from './Scope'
import {Trend} from './Trend'
import {Popup} from './Popup'
import {Cover} from './Shelf'
import {directAi,onSite} from '../reviewProtocol'
import {useReadings} from '../studio/Progress'
import {Volumes} from '../studio/Volumes'
const Today=import.meta.env.MODE==='hosted'?lazy(()=>import('../learning/Planner').then(m=>({default:m.Today}))):null
function PaperRow({paper,draft,recent}:{paper:Paper;draft?:Attempt;recent?:Attempt}){
  const {state,go}=useApp()
  const subject=state.subjects.find(s=>s.id===paper.subjectId)?.name
  const count=paper.questions.length
  const done=draft?.snapshot.exam.questions.filter(q=>isAnswered(draft.answers[q.id])).length
  const graded=recent&&latestGrade(state,recent.id)
  const open=()=>go(draft?'attempt/'+draft.id:recent?'results/'+recent.id:'library/'+paper.subjectId+'?paper='+paper.id)
  return <button className="shelf-row" onClick={open}>
    <Cover subject={paper.subjectId}/>
    <span className="shelf-text"><strong title={paper.title}>{paper.title}</strong>
      <span><span>{subject}</span><i/> {count} 题 <i/> {paper.demo?'示例题':paper.kind}</span>
    </span>
    <span className={'shelf-status '+(draft?'ongoing':recent?'finished':'idle')}>
      {draft?<><span className="small-progress"><span style={{width:100*done!/draft.snapshot.exam.questions.length+'%'}}/></span>{done} / {draft.snapshot.exam.questions.length}</>:
       recent?<><CircleCheck size={14}/>{graded?'已批改':'待批改'}</>:<>未开始</>}
    </span>
    <span className="shelf-action">{draft?'继续作答':recent?graded?'查看成绩':'前往批改':'开始练习'}<ChevronRight size={15}/></span>
  </button>
}

function Week({date,rows,attempts}:{date:Date;rows:Row[];attempts:Attempt[]}){
  const {go}=useApp()
  const [offset,setOffset]=useState(0)
  const selected=daysFrom(date,offset)
  const today=dayKey(date),selectedDay=dayKey(selected)
  const dow=(selected.getDay()+6)%7
  const monday=daysFrom(selected,-dow)
  const submitted=attempts.filter(a=>a.submittedAt)
  const records=submitted.filter(a=>dayKey(new Date(a.submittedAt!))===selectedDay)
  const drafts=offset===0?attempts.filter(a=>!a.submittedAt):[]
  const goals=rows.filter(r=>r.status!=='已掌握'&&(r.wrong||r.corrections.at(-1)?.remindAt))
  const review=goals.filter(row=>{
    const key=row.corrections.at(-1)?.remindAt
    if(key)return offset===0?key<=today:key===selectedDay
    return !row.corrections.length&&offset===0
  }).sort((a,b)=>(a.corrections.at(-1)?.remindAt??'9999').localeCompare(b.corrections.at(-1)?.remindAt??'9999'))
  const pending=review.length+drafts.length
  const name=offset===0?'今日':offset===-1?'昨日':offset===1?'明日':selected.getMonth()+1+' 月 '+selected.getDate()+' 日'
  return <section className="mist-block week-plan">
    <div className="block-head">
      <h2>待办与复习</h2>
      <div className="week-controls">
        {offset!==0&&<button onClick={()=>setOffset(0)} className="reset-day">今天</button>}
        <button onClick={()=>setOffset(offset-7)} aria-label="上一周"><ChevronLeft size={17}/></button>
        <span>{selected.getMonth()+1} 月</span>
        <button onClick={()=>setOffset(offset+7)} aria-label="下一周"><ChevronRight size={17}/></button>
      </div>
    </div>
    <div className="day-strip" aria-label="复习日历">
      {Array.from('一二三四五六日',(label,i)=>{
        const d=daysFrom(monday,i),key=dayKey(d)
        const done=submitted.some(a=>dayKey(new Date(a.submittedAt!))===key)
        const scheduled=goals.some(r=>r.corrections.at(-1)?.remindAt===key)
        const hint=(d.getMonth()+1)+' 月 '+d.getDate()+' 日，星期'+label+(done?'，有交卷':'')+(scheduled?'，有复习':'')
        return <button key={key} aria-pressed={key===selectedDay} aria-current={key===today?'date':undefined}
          title={hint} aria-label={hint} onClick={()=>setOffset(offset+i-dow)} className={done?'submitted-day':scheduled?'due-day':''}>
          <span>{label}</span><b>{d.getDate()}</b><i/>
        </button>
      })}
    </div>
    <div className="day-info" aria-live="polite">
      <div className="day-head"><strong>{name}{pending||!records.length?'任务':'记录'}</strong>
        <span>{pending?pending+' 项待完成':records.length?records.length+' 份已交卷':'暂无安排'}</span></div>
      <div className="day-list" key={selectedDay}>
      {drafts.map(a=><button className="task" key={a.id} onClick={()=>go('attempt/'+a.id)}>
        <span className="task-glyph fern"><BookOpen size={18}/></span>
        <span><strong>{a.snapshot.exam.title}</strong><small>{a.snapshot.subject.name} · 继续作答</small></span><ChevronRight size={16}/>
      </button>)}
      {review.map(r=>{
        const {attempt,q}=r,practice=!!r.corrections.length
        const no=attempt.snapshot.exam.questions.findIndex(item=>item.id===q.id)+1
        return <button className="task" key={attempt.id+'/'+q.id} onClick={()=>go('review/'+attempt.id+'/'+q.id+(r.wrong?'?scope=wrong':''))}>
          <span className={'task-glyph '+(practice?'repeat':'correct')}>{practice?<RotateCcw size={18}/>:<PenLine size={18}/>}</span>
          <span><strong>{practice?'复习':'订正'}{q.tags[0]?' · '+q.tags[0]:'第 '+no+' 题'}</strong><small>{attempt.snapshot.subject.name} · 第 {no} 题{practice?' · '+r.corrections.at(-1)?.remindAt:''}</small></span>
          <ChevronRight size={16}/>
        </button>
      })}
      {!pending&&records.map(a=><button className="task" key={a.id} onClick={()=>go('results/'+a.id)}>
        <span className="task-glyph repeat"><FileCheck2 size={17}/></span>
        <span><strong>{a.snapshot.exam.title}</strong><small>{a.snapshot.subject.name} · {formatDate(a.submittedAt!)}</small></span><ChevronRight size={16}/>
      </button>)}
      {!records.length&&!pending&&<div className="quiet-space"><Check size={18}/>{offset>0?'这一天没有复习安排':offset<0?'这一天没有交卷记录':'今天没有待办，可以练习新题。'}</div>}
      </div>
    </div>
    {onSite&&<button className="to-book" onClick={()=>go('tasks')}>今日学习任务 <CalendarDays size={15}/></button>}
    <button className="to-book" onClick={()=>go('wrongs')}>打开错题本 <ArrowRight size={15}/></button>
  </section>
}
function greeting(h:number){
  return h<5?'夜深了，早点休息':h<11?'早上好，欢迎回来':h<14?'中午好，欢迎回来':h<18?'下午好，欢迎回来':'晚上好，欢迎回来'
}
export function Home({today,scene}:{today:Date;scene:boolean}){
  const {state,go}=useApp()
  const [filter,setFilter]=useState(emptyScope)
  const [modal,open]=useState<''|'scope'|'trend'>('')
  const close=()=>open('')
  const scope=subjectsFor(state).find(s=>s.id===filter.subjectId)
  const subject=scope?.id??''
  const rows=useMemo(()=>learningRows(state,{...allFilters,subjectId:subject}),[state,subject])
  const data=useMemo(()=>summarize(filter.days?rows.filter(({attempt:a})=>withinDays(a.submittedAt??a.updatedAt,filter.days)):rows,state),[state,rows,filter.days,today])
  const papers=state.papers.filter(p=>!archivedPaper(state,p)&&(!subject||subject===p.subjectId))
    .sort((a,b)=>Number(a.demo)-Number(b.demo)||b.updatedAt.localeCompare(a.updatedAt))
  const attempts=state.attempts.filter(a=>!subject||a.snapshot.subject.id===subject).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
  const history=attempts.filter(a=>withinDays(a.submittedAt??a.updatedAt,filter.days))
  const drafts=attempts.filter(a=>!a.submittedAt)
  const readings=useReadings(state)
  const latest=drafts[0]
  const waiting=attempts.find(a=>a.submittedAt&&!latestGrade(state,a.id))
  const next=latest??waiting??attempts[0]
  const answered=latest?.snapshot.exam.questions.filter(q=>isAnswered(latest.answers[q.id])).length
  const library=subject?'library/'+subject:'library'
  const topics=data.topics.filter(t=>t.status==='需巩固'||t.status==='优先复习')
  const stats=[
    {name:'累计作答',value:data.attempted.toLocaleString('zh-CN'),unit:'题',icon:FileCheck2,tone:'fern',click:()=>go('results'),hint:'查看成绩与批改'},
    {name:'答题正确率',value:data.graded?(100*data.correct/data.graded).toFixed(1):'—',unit:data.graded?'%':'',icon:Target,tone:'lake-blue',click:()=>open('trend'),hint:'查看正确率趋势'},
    {name:'收录错题',value:data.wrong,unit:'题',icon:NotebookPen,tone:'tea',click:()=>go('wrongs'),hint:'打开错题本'},
    {name:'待巩固知识点',value:topics.length,unit:'项',icon:Layers,tone:'iris',click:()=>go('analysis'),hint:'查看知识点掌握情况'}
  ]
  return <>
    <div className={'room-intro'+(!onSite?' local-desk':'')}>
      <section className="room-lead">
        {scene&&<div className="morning etched-hills" aria-hidden="true"><Landscape/></div>}
        <div className="desk-body">
          <span className="room-day"><CalendarDays size={15}/><time dateTime={dayKey(today)}>{today.getMonth()+1} 月 {today.getDate()} 日　星期{'日一二三四五六'[today.getDay()]}</time></span>
          <h1 aria-label={'学习仪表盘 · '+greeting(today.getHours())}>{greeting(today.getHours())}</h1>
          {latest?<p title={latest.snapshot.exam.title}>{latest.snapshot.exam.title}<span>已答 {answered} / {latest.snapshot.exam.questions.length} 题</span></p>:
            next?<p title={next.snapshot.exam.title}>{next.snapshot.exam.title}<span>{waiting?'待批改':'已批改'}</span></p>:
            <p>{papers.length?'选一份试卷，开始今天的练习。':'导入一份试卷，开始今天的练习。'}</p>}
          <div className="desk-actions">
            <button className="btn primary" onClick={()=>go(latest?'attempt/'+latest.id:next?'results/'+next.id:library)}>{latest?'继续作答':waiting?'前往批改':next?'查看成绩':'打开题库'}<ArrowRight size={16}/></button>
            <button className="btn import-demo" onClick={()=>go('import')}><Upload size={16}/>导入试卷</button>
            {directAi&&<button className="btn ai-entry" onClick={()=>go('import?tab=ai')}>AI 出题与拍题</button>}
          </div>
        </div>
        {scene&&<div aria-hidden="true" className="desk-books"><i data-cloth="azure"/><i data-cloth="honey"/><i data-cloth="fern"/><i data-cloth="clay"/><i data-cloth="slate"/></div>}
      </section>
      {onSite&&Today&&<Suspense fallback={<div className="desk-today">正在读取今日学习清单…</div>}><Today day={dayKey(today)}/></Suspense>}
    </div>
    <section className="study-counts" aria-label="学习概览">
      {stats.map(({name,value,unit,icon:Icon,tone,click,hint})=><button key={name} className={'count '+tone} onClick={click} title={hint}>
        <span className="count-icon"><Icon size={18} strokeWidth={1.65}/></span>
        <span className="count-data"><span>{name}{name==='答题正确率'&&<ChartSpline size={14}/>}</span>
          <strong>{value}<small>{unit}</small></strong>
        </span>
      </button>)}
    </section>
    {(scope||filter.days)&&<div className="active-range">
      <button className="text-button" onClick={()=>open('scope')}>{scope?.name??'全部科目'} · {periods.find(p=>p[0]===filter.days)?.[1]}</button>
      <button className="text-button" onClick={()=>setFilter(emptyScope)}>清除筛选</button>
    </div>}
    <Volumes hosted={onSite}/>
    <div className="home-columns">
      <section className="mist-block shelf">
        <div className="block-head">
          <h2>最近试卷</h2>
          <div className="shelf-tools">
            <button className="scope-toggle" title="筛选科目与统计时间" aria-haspopup="dialog" aria-label="筛选科目" onClick={()=>open('scope')}>
              <span>{scope?.name??'全部科目'}</span><ChevronDown size={14}/>
            </button>
            {scope&&<button className="clear-scope" onClick={()=>setFilter({...filter,subjectId:''})} aria-label="清除科目筛选"><X size={14}/></button>}
            <button className="more-link" onClick={()=>go(library)}>全部试卷<ArrowRight size={15}/></button>
          </div>
        </div>
        <div className="shelf-list">
          {papers.slice(0,4).map(p=><PaperRow key={p.id} paper={p} draft={readings.get(p.id)?.draft} recent={readings.get(p.id)?.record}/>)}
          {!papers.length&&<div className="quiet-space"><BookOpen size={21}/>当前科目还没有试卷</div>}
        </div>
      </section>
      <Week date={today} rows={rows} attempts={attempts}/>
    </div>
    <section className="mist-block activity">
      <div className="block-head"><h2>最近学习记录</h2>
        <div className="shelf-tools">
          <button className="trend-trigger" onClick={()=>open('trend')}><ChartSpline size={16}/>答题趋势</button>
          <button className="more-link" onClick={()=>go('results')}>全部记录<ArrowRight size={15}/></button>
        </div>
      </div>
      {!history.length&&<div className="quiet-space"><Clock3 size={18}/>{filter.days?'所选时间内没有作答记录。':'完成练习后会显示作答记录。'}</div>}
      <div className="history-table">
        {history.slice(0,5).map(a=>{
          const rec=data.trend.find(t=>t.id===a.id)
          return <button className="log-row" key={a.id} onClick={()=>go((a.submittedAt?'results/':'attempt/')+a.id)}>
            <span className="log-day">{formatDate(a.updatedAt)}</span>
            <strong>{a.snapshot.exam.title}</strong><span>{a.snapshot.subject.name}</span>
            <span>{Math.round(a.elapsedMs/60000)} 分钟</span>
            <span className={rec?'log-result':''}>{rec?rec.score+' / '+rec.max+' 分':a.submittedAt?'待批改':'作答中'}</span>
            <ChevronRight size={16}/>
          </button>
        })}
      </div>
    </section>
    <ScoreTrend data={data}/>
    {modal==='scope'&&<Popup label="筛选科目与时间" close={close}><Scope value={filter} apply={setFilter} close={close}/></Popup>}
    {modal==='trend'&&<Popup label="答题趋势" close={close} extra={
      <div className="trend-hint"><Info size={15}/><span>曲线按交卷顺序显示每份试卷的正确率，变化值与前一个等长周期比较。</span></div>}>
      <Trend rows={rows} date={today}/>
    </Popup>}
  </>
}
