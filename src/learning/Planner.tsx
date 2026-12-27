// <!-- Lucian UX/UI Prompt #014 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#014 -->
import {SlidingRange} from '../studio/SlidingRange'
import {useCallback,useState,useEffect,useRef,type CSSProperties} from 'react'
import {Plus,PenLine,CalendarDays,Clock3,FileText,MessagesSquare,RefreshCw,Archive,MessageCircle,RotateCcw,Copy,ChevronDown,BookOpen} from 'lucide-react'
import {useApp} from '../context'
import {id,archivedPaper,formatError,isAnswered,type Paper} from '../model'
import {dayKey,daysFrom} from '../design/subjects'
import {StartDialog} from '../library'
import {Notice} from '../ui'
import {completed,phase,planFields,taskSchema,type PlanFields,type Task,type PlanChange} from './plan'
import {getTasks,service} from './client'
import {Hero,Dialog,Jacket,copyText} from './Common'
import {Calendar} from './Calendar'
import './lucian-014.css'
import './planner.css'

const today=()=>dayKey(new Date())
const label=(day:string)=>day===today()?'今天':day===dayKey(daysFrom(new Date(),1))?'明天':day.slice(0,4)===today().slice(0,4)?day.slice(5):day
function fresh():PlanChange{
  return {id:id(),operationId:id(),expectedVersion:0,fields:{title:'',due:today(),minutes:20,priority:'中',done:false,archived:false}}
}
const change=(t:Task,patch:Partial<PlanFields>={}):PlanChange=>({id:t.id,operationId:id(),expectedVersion:t.version,fields:{...t.fields,...patch}})
const options=['今天','全部','已完成','已归档'] as const
type View=(typeof options)[number]
type Edit={value:PlanChange;confirm?:string}
function Editor({modal,close,commit}:{modal:Edit;close:()=>void;commit:(v:PlanChange)=>Promise<void>}){
  const {state}=useApp()
  const [f,edit]=useState(modal.value.fields),[show,toggle]=useState(false)
  const [working,lock]=useState(false),[issue,warn]=useState('')
  const set=(patch:Partial<PlanFields>)=>edit(old=>({...old,...patch}))
  const chapters=state.chapters.filter(c=>c.subjectId===f.subjectId&&!c.archived)
  const papers=state.papers.filter(p=>!archivedPaper(state,p)&&(!f.subjectId||p.subjectId===f.subjectId)&&(!f.chapterId||p.chapterId===f.chapterId))
  const choosePaper=(p?:Paper)=>{
    if(!p){set({examId:undefined,examTitle:undefined});return}
    set({examId:p.id,examTitle:p.title,subjectId:p.subjectId,subjectName:state.subjects.find(x=>x.id===p.subjectId)?.name,
      chapterId:p.chapterId,chapterName:state.chapters.find(c=>c.id===p.chapterId)?.name,
      title:f.title||p.title,minutes:p.minutes||f.minutes})
  }
  const title=modal.confirm||(modal.value.expectedVersion?'调整学习任务':'新建学习任务')
  const submit=async()=>{
    if(working)return
    lock(true);warn('')
    try{
      const checked=planFields.safeParse(f)
      if(!checked.success)throw Error('请核对名称、科目、时长以及来源链接。仅支持 chatgpt.com 的原对话链接。')
      await commit({...modal.value,fields:checked.data})
    }catch(e){warn(formatError(e));lock(false)}
  }
  return <Dialog title={title} close={()=>{if(!working)close()}}>
    <form className="stack" onSubmit={e=>{e.preventDefault();void submit()}}>
      {modal.confirm?<><h3>{f.title}</h3><p>{f.due} · {f.priority}优先级 · {f.minutes} 分钟</p>
        <small>只更新这项计划，保留原试卷、答卷和批改记录。</small></>:<>
        <label className="field">任务名称<input autoFocus maxLength={160} required placeholder="填写目标，也可选择试卷自动填写" value={f.title} onChange={e=>set({title:e.target.value})}/></label>
        <div className="field-pair">
          <label className="field">关联科目<select value={f.subjectId??''} onChange={e=>{
            const s=state.subjects.find(x=>x.id===e.target.value)
            set({subjectId:s?.id,subjectName:s?.name,chapterId:undefined,chapterName:undefined,examId:undefined,examTitle:undefined})
          }}><option value="">不限科目</option>
          {f.subjectId&&!state.subjects.some(s=>s.id===f.subjectId&&!s.archived)&&<option value={f.subjectId}>{f.subjectName} · 未在本机启用</option>}
          {state.subjects.filter(s=>!s.archived).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="field">关联章节<select disabled={!f.subjectId} value={f.chapterId??''} onChange={e=>{
            const c=chapters.find(x=>x.id===e.target.value)
            set({chapterId:c?.id,chapterName:c?.name,examId:undefined,examTitle:undefined})
          }}><option value="">不限章节</option>
          {f.chapterId&&!chapters.some(c=>c.id===f.chapterId)&&<option value={f.chapterId}>{f.chapterName} · 未在本机启用</option>}
          {chapters.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        </div>
        <label className="field">关联试卷<select aria-label="关联试卷" value={f.examId??''} onChange={e=>choosePaper(papers.find(p=>p.id===e.target.value))}>
          <option value="">独立任务，不关联试卷</option>
          {f.examId&&!papers.some(p=>p.id===f.examId)&&<option value={f.examId}>{f.examTitle} · 未在本机启用</option>}
          {papers.map(p=><option value={p.id} key={p.id}>{p.title}{p.demo?' · 示例题':''}</option>)}</select></label>
        <div className="field-pair">
          <label className="field">优先级<select value={f.priority} onChange={e=>set({priority:e.target.value as PlanFields['priority']})}>
            {['高','中','低'].map(v=><option key={v}>{v}</option>)}</select></label>
          <label className="field">预计时长（分钟）<input required type="number" min={1} max={1440} value={f.minutes||''} onChange={e=>set({minutes:Number(e.target.value)})}/></label>
        </div>
        <label className="field">来源对话链接（可选）<input type="url" maxLength={320} placeholder="https://chatgpt.com/c/…" value={f.sourceChatUrl||''} onChange={e=>set({sourceChatUrl:e.target.value.trim()||undefined})}/></label>
        <div className="field">到期日<button className="btn field-button" aria-expanded={show} type="button" onClick={()=>toggle(!show)}><CalendarDays size={17}/>{f.due}<ChevronDown size={15}/></button></div>
        {show&&<Calendar initial={f.due} onChange={due=>set({due})}/>}
        <small>计划保存在你的私人站。由任务进入答题时会同步完成状态，答卷与图片仍按交卷时的选择处理。</small>
      </>}
      {issue&&<p role="alert" className="error">{issue}</p>}
      <div className="bar right"><button type="button" className="btn" disabled={working} onClick={close}>取消</button>
        <button className="btn primary" disabled={working||!f.title.trim()}>{working?'保存中…':modal.confirm?'确认':modal.value.expectedVersion?'保存调整':'加入清单'}</button></div>
    </form>
  </Dialog>
}
function Chat({task,edit}:{task?:Task;edit:()=>void}){
  const {state,go,toast}=useApp()
  const f=task?.fields,paper=state.papers.find(p=>p.id===f?.examId)
  const link=f?.sourceChatUrl||paper?.chatSource?.url
  const prompt=task?'@StudyLoop 请先读取任务 '+task.id+'，再预览把「'+f!.title+'」调整到明天、设为高优先级。等我确认后保存。':
    '@StudyLoop 请读取我的题库目录和今天的学习任务，帮我安排一次 20 分钟的练习。先展示计划，等我确认后保存。'
  const [fallback,show]=useState('')
  return <aside className="card chat-panel" id="study-chat">
    <div className="title-row"><h2><MessagesSquare size={20}/>学习对话</h2><span className="pill">@StudyLoop</span></div>
    {f&&<div className="bot-message">
      <div className="hint-title"><Jacket subject={f.subjectId} name={f.subjectName}/><b>{f.title}</b></div>
      <p>{[f.subjectName,f.chapterName,f.examTitle].filter(Boolean).join(' · ')||'独立学习任务'}</p>
      {link?<a className="text-link" rel="noopener noreferrer" target="_blank" href={link}>{f.sourceChatUrl?'打开原对话':'打开试卷来源对话'}</a>:
        <small>{task?.bound?'已记录来源会话，宿主未提供可打开的链接。':'尚未关联可打开的对话链接。'}</small>}
      <button className="text-link" onClick={edit}><PenLine size={14}/>{f.sourceChatUrl?'修改来源链接':'补充来源链接'}</button>
    </div>}
    <div><h3>{task?'在对话中调整':'从对话安排学习'}</h3><p className="guide">复制请求到普通学习聊天，选择 @StudyLoop。确认计划后，回到这里刷新清单。</p></div>
    <div className="soft request">{task?prompt.replace('任务 '+task.id,'这项任务'):prompt}</div>
    <button className="btn subtle" onClick={async()=>{if(await copyText(prompt)){show('');toast('已复制请求，请粘贴到学习对话中。')}else show(prompt)}}><Copy size={16}/>复制对话请求</button>
    {fallback&&<textarea aria-label="手动复制请求" readOnly onFocus={e=>e.target.select()} value={fallback}/>}
    <button className="text-link" onClick={()=>go('cloud')}><BookOpen size={16}/>查看聊天导入的试卷</button>
  </aside>
}
function useTaskList(){
  const [tasks,update]=useState<Task[]>([]),[busy,load]=useState(true),[error,warn]=useState('')
  const gen=useRef(0)
  const refresh=useCallback(async()=>{
    if(document.hidden)return
    const n=++gen.current
    try{const rows=await getTasks();if(n===gen.current){update(rows);warn('')}}
    catch(e){if(n===gen.current)warn(formatError(e))}
    finally{if(n===gen.current)load(false)}
  },[])
  useEffect(()=>{
    const events=['focus','online','plans-updated']
    events.forEach(e=>window.addEventListener(e,refresh));document.addEventListener('visibilitychange',refresh)
    const interval=setInterval(refresh,60000)
    void refresh()
    return ()=>{gen.current++;clearInterval(interval);events.forEach(e=>window.removeEventListener(e,refresh));document.removeEventListener('visibilitychange',refresh)}
  },[refresh])
  return {gen,error,busy,tasks,update,refresh}
}
export default function Planner({focus}:{focus?:string}){
  const {state,go,toast,apply}=useApp()
  const [view,filter]=useState<View>(focus?'全部':'今天'),[selected,pick]=useState(focus)
  const [modal,show]=useState<Edit>()
  const [start,begin]=useState<{paper:Paper;task:Task}>()
  const {gen,error,busy,tasks,update,refresh}=useTaskList()
  useEffect(()=>{
    if(!busy&&focus){
      const t=tasks.find(t=>t.id===focus)
      if(t?.fields.archived)filter('已归档')
      requestAnimationFrame(()=>document.getElementById('task-'+focus)?.scrollIntoView({block:'nearest'}))
    }
  },[busy,focus])
  const active=tasks.filter(t=>!t.fields.archived),day=active.filter(t=>t.fields.due===today()),open=day.filter(t=>!completed(t))
  const groups={'今天':day,'全部':active,'已完成':active.filter(completed),'已归档':tasks.filter(t=>t.fields.archived)}
  const items=groups[view],count=items.length,n=items.filter(completed).length
  const overdue=active.filter(t=>t.fields.due<today()&&!completed(t))
  const chosen=tasks.find(t=>t.id===selected)??items[0]
  const edit=(t:Task)=>show({value:change(t)})
  const commit=async(v:PlanChange)=>{
    const saved=await service('tasks','save',v,taskSchema)
    gen.current++
    update(old=>[saved,...old.filter(x=>x.id!==saved.id)])
    pick(saved.id);show(undefined);filter(saved.fields.archived?'已归档':saved.fields.due===today()?'今天':'全部')
    toast('已保存「'+saved.fields.title+'」')
    void refresh()
  }
  async function launch(t:Task){
    const p=state.papers.find(x=>x.id===t.fields.examId)
    if(!p)return
    const ongoing=state.attempts.findLast(a=>a.examId===p.id&&!a.submittedAt&&!a.retryOf)
    if(!ongoing){begin({paper:p,task:t});return}
    if(ongoing.taskLink!==t.link){
      if(ongoing.taskLink&&active.some(x=>x.link===ongoing.taskLink&&!completed(x))){toast('这份草稿已关联另一项待办，请先完成原任务。',true);return}
      if(!window.confirm('将现有草稿关联到这项任务并继续？草稿内容会保留。'))return
      try{await apply(s=>{
        const a=s.attempts.find(x=>x.id===ongoing.id)
        if(!a||a.submittedAt||a.taskLink!==ongoing.taskLink)throw Error('草稿状态已变化，请重新打开。')
        return {...s,attempts:s.attempts.map(x=>x===a?{...a,taskLink:t.link}:x)}
      })}catch(e){toast(formatError(e),true);return}
    }
    go('attempt/'+ongoing.id)
  }
  return <div className="learning"><div className="lab">
    <Hero title="今日学习任务" summary={busy?'正在读取清单…':error?'暂时无法刷新，请重试。':open.length?'还有 '+open.length+' 项待完成，预计需要 '+open.reduce((s,t)=>s+t.fields.minutes,0)+' 分钟。':day.length?'今天的任务已完成。':'从一份试卷或一段学习对话开始。'}>
      <button className="btn primary" onClick={()=>show({value:fresh()})}><Plus size={17}/>新建任务</button></Hero>
    <div className="plan-grid">
      <section className={'card ux u014 planner'+(count&&count===n?' is-all':'')} style={{'--p':n/(count||1)} as CSSProperties}>
        <div className="u014-head"><div><b>学习清单</b><span className="u014-sub" aria-live="polite">
          <span>已完成 {n} 项，共 {count} 项</span><span>全部 {count} 项已完成</span></span></div>
          <button className="icon" aria-label="刷新任务" onClick={()=>void refresh()}><RefreshCw size={16}/></button>
          <div className="u014-ring" aria-hidden="true"><svg viewBox="0 0 48 48"><circle className="bg" cx="24" cy="24" r="20"/><circle className="fg" cx="24" cy="24" r="20"/></svg>
            <span className="u014-num">{n}/{count}</span><span className="u014-done"><svg viewBox="0 0 16 16"><path d="M3.5 8.4l3 3 6-6.4"/></svg></span></div></div>
        <SlidingRange label="清单范围" items={options.map(v=>v+' '+groups[v].length)} current={options.indexOf(view)}
          choose={i=>{filter(options[i]);pick(undefined)}} panelId="task-list" rows=".plan-item"/>
        <Notice message={error} kind="error"/>
        {view==='今天'&&overdue.length>0&&<button className="text-link overdue" onClick={()=>filter('全部')}>另有 {overdue.length} 项已过期，查看全部</button>}
        <ul className="u014-list" id="task-list" aria-label={view+'的任务'}>{items.map(t=>{
          const f=t.fields,done=completed(t)
          const paper=state.papers.find(p=>p.id===f.examId)
          const draft=state.attempts.findLast(a=>a.examId===f.examId&&!a.submittedAt&&!a.retryOf)
          const record=state.attempts.find(a=>a.id===t.attemptId)
          return <li className="plan-item" key={t.id} id={'task-'+t.id} data-done={done} data-picked={t.id===selected}>
            <div className="task-main">
              <label className="u014-row">
                <input className="u014-in" type="checkbox" aria-label={f.title} checked={done} disabled={f.archived}
                  onChange={()=>show({value:change(t,{done:!done}),confirm:done?'重新打开任务？':'确认完成任务？'})}/>
                <span className="u014-box" aria-hidden="true"><svg viewBox="0 0 26 26"><path d="M7.5 13.5l3.8 3.8 7.4-8"/></svg></span>
                <span className="u014-t">{f.title}</span>
                <span className="u014-tag" style={{'--k':done?'var(--teal-text)':f.priority==='高'?'var(--amber-text)':f.priority==='中'?'var(--blue-text)':'var(--dim)'} as CSSProperties}>{done?phase(t):f.priority+'优先级'}</span>
              </label>
              {!f.archived&&<button className="icon" aria-label={'调整任务 '+f.title} onClick={()=>edit(t)}><PenLine size={16}/></button>}
              <button className="icon" aria-label={(f.archived?'恢复':'归档')+'任务 '+f.title} onClick={()=>show({value:change(t,{archived:!f.archived}),confirm:f.archived?'恢复这项任务？':'归档这项任务？'})}>
                {f.archived?<RotateCcw size={16}/>:<Archive size={16}/>}</button>
            </div>
            <div className="task-bottom"><Jacket subject={f.subjectId} name={f.subjectName}/><div className="task-info">
              <div className="detail"><span>{[f.subjectName,f.chapterName].filter(Boolean).join(' · ')||'自主学习'}</span><span className={f.due<today()&&!done?'error':''}><CalendarDays size={14}/>{label(f.due)}{f.due<today()&&!done?'到期':''}</span><span><Clock3 size={14}/>{f.minutes} 分钟</span></div>
              <div className="detail">{f.examId&&<button className="text-link" onClick={()=>go(paper?'library/'+paper.subjectId:'cloud')}><FileText size={15}/>{paper?.title??f.examTitle}</button>}
                <button className="text-link" onClick={()=>{pick(t.id);document.getElementById('study-chat')?.scrollIntoView({block:'nearest'})}}><MessageCircle size={15}/>{t.origin==='chat'?'来源对话':'关联对话'}</button></div>
              {t.submittedAt&&<small>{t.cloudGrade?'云端批改已关联':t.gradedAt?'本机批改已记录':t.cloudSubmission?'已同步答卷':'已记录交卷状态'}</small>}
              {f.examId&&!paper&&<small>本机尚无对应试卷，请检查聊天导入或原设备。</small>}
            </div>
            {!f.archived&&(record?<button className="btn" onClick={()=>go('results/'+record.id)}>查看记录</button>:
              !done&&paper?<button className="btn subtle" onClick={()=>void launch(t)}>{draft?'继续 '+draft.snapshot.exam.questions.filter(q=>isAnswered(draft.answers[q.id])).length+'/'+draft.snapshot.exam.questions.length:'开始练习'}</button>:
              !done&&!f.examId?<button className="btn" onClick={()=>edit(t)}>关联试卷</button>:null)}
            </div>
          </li>
        })}</ul>
        {!busy&&!error&&!count&&<div className="empty">{view==='今天'?'今天还没有安排，试试新建任务。':'这里还没有任务。'}</div>}
      </section>
      <Chat task={chosen} edit={()=>chosen&&edit(chosen)}/>
    </div>
    {modal&&<Editor modal={modal} close={()=>show(undefined)} commit={commit}/>}
    {start&&<StartDialog paper={start.paper} taskLink={start.task.link} close={()=>begin(undefined)}/>}
  </div></div>
}

/** Same task feed, change schema and explicit confirmation as the full checklist. */
export function Today({day}:{day:string}){
  const {go,toast}=useApp()
  const {gen,error,busy,tasks,update,refresh}=useTaskList()
  const [modal,show]=useState<Edit>()
  const items=tasks.filter(t=>!t.fields.archived&&t.fields.due===day)
  const count=items.length,n=items.filter(completed).length
  const minutes=items.reduce((v,t)=>v+(completed(t)?0:t.fields.minutes),0)
  const overdue=tasks.filter(t=>!t.fields.archived&&t.fields.due<day&&!completed(t)).length
  async function commit(v:PlanChange){
    const saved=await service('tasks','save',v,taskSchema)
    gen.current++
    update(old=>old.map(x=>x.id===saved.id?saved:x))
    show(undefined)
    toast(saved.fields.done?'已完成「'+saved.fields.title+'」':'任务已重新打开')
    void refresh()
  }
  return <div className="learning today-wrap">
    <section className={'desk-today ux u014'+(count&&n===count?' is-all':'')} style={{'--p':n/(count||1)} as CSSProperties} aria-label="今日学习">
      <div className="u014-head"><div><h2>今日学习</h2><div className="u014-sub" aria-live="polite">
        <span>{busy?'正在读取清单…':error?'清单读取失败':count?'剩余 '+(count-n)+' 项 · 约 '+minutes+' 分钟':'今天还没有安排'}</span>
        <span>今天的任务已全部完成</span>
      </div></div>
      <div className="u014-ring" aria-hidden="true"><svg viewBox="0 0 48 48"><circle className="bg" cx="24" cy="24" r="20"/><circle className="fg" cx="24" cy="24" r="20"/></svg>
        <span className="u014-num">{n}/{count}</span><span className="u014-done"><svg viewBox="0 0 16 16"><path d="M3.5 8.4l3 3 6-6.4"/></svg></span></div></div>
      {error?<button className="text-button" title={error} onClick={()=>void refresh()}>重新读取任务</button>:
      <ul className="u014-list">{items.slice(0,3).map(t=>{
        const f=t.fields,done=completed(t)
        return <li key={t.id} className="u014-row">
          <label title={done?'重新打开任务':'标为完成'}><input className="u014-in" type="checkbox" checked={done} aria-label={f.title}
            onChange={()=>show({value:change(t,{done:!done}),confirm:done?'重新打开任务？':'确认完成任务？'})}/>
            <span className="u014-box" aria-hidden="true"><svg viewBox="0 0 26 26"><path d="M7.5 13.5l3.8 3.8 7.4-8"/></svg></span>
          </label>
          <button className="u014-t" title={f.title} onClick={()=>go('tasks/'+t.id)}>{f.title}</button>
          <span className="u014-tag" style={{'--k':done?'var(--teal-text)':f.priority==='高'?'var(--amber-text)':f.minutes>=30?'var(--teal-text)':'var(--violet-text)'} as CSSProperties}>{done?phase(t):f.priority==='高'?'重点':f.minutes+' 分钟'}</span>
        </li>
      })}</ul>}
      {!busy&&!error&&!count&&<p className="desk-blank">从一道题或一章讲义开始，给今天留一个小目标。</p>}
      <footer><span>{overdue?overdue+' 项已逾期':count>3?'另有 '+(count-3)+' 项':''}</span>
      <button className="text-button" onClick={()=>go('tasks')}>{count?'全部任务':'安排今天'} <ChevronDown size={15}/></button></footer>
    </section>
    {modal&&<Editor modal={modal} close={()=>show(undefined)} commit={commit}/>}
  </div>
}
