import {useState,type FormEvent} from 'react'
import {CalendarDays,ChevronRight,History,NotebookPen,PencilLine} from 'lucide-react'
import {useApp} from '../context'
import {formatDate,formatError} from '../model'
import {Modal} from '../ui'
import {readLearning,record} from './client'
import {activity,type Activity,type AtlasPoint,type LearningEntry,type LearningInput,type LearningPage} from './model'

const kinds={lesson:'新课',review:'复习',correction:'更正',clear:'撤回'}
const ratings={needsReview:'还需复习',understood:'已理解',mastered:'已掌握'}
type Choice=keyof typeof ratings|''
const label=(v:Activity)=>v.kind==='clear'?'已撤回当前状态':v.selfAssessment?'自评 · '+ratings[v.selfAssessment.value]:'未自评'

function Entry({row}:{row:LearningEntry}){
  const a=row.activity
  return <div className="at-log-entry">
    <strong>{kinds[a.kind]} · {label(a)}</strong>
    <small>{formatDate(row.createdAt)} · {row.author==='agent'?'聊天同步':'本人记录'} · 对应稿 v{row.version}</small>
    {a.reviewOn&&<p className="at-log-date"><CalendarDays size={14}/>计划复习 {a.reviewOn}</p>}
    <p>{a.source}</p>
    {a.selfAssessment&&<p>自评依据 · {a.selfAssessment.basis}</p>}
    {a.note&&<p>笔记 · {a.note}</p>}
  </div>
}

export function PendingLesson({entry,skip,change}:{entry:LearningEntry,skip:boolean,change:(value:boolean)=>void}){
  return <section className="at-staged">
    <h3><NotebookPen size={16}/>随稿提交的学习记录</h3>
    <Entry row={entry}/>
    <label className="at-check"><input type="checkbox" checked={!skip} onChange={e=>change(!e.target.checked)}/>随讲解一并收录这条记录</label>
    <small>取消勾选可只收录讲解。退回或另存修改稿后，这条记录不会生效。</small>
  </section>
}

function Journal({id,page,close}:{id:string,page:LearningPage,close:()=>void}){
  const [rows,set]=useState(page.history)
  const [next,before]=useState(page.next)
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  async function more(){
    if(!next||busy)return
    wait(true);fail('')
    try{
      const result=await readLearning(id,next)
      set(old=>[...old,...result.history])
      before(result.next)
    }catch(e){fail(formatError(e))}finally{wait(false)}
  }
  return <Modal title="学习记录" close={close}>
    <div className="at-journal">
      <small>每条记录来自一次明确提交。更正或撤回会追加新记录，原记录保留在这里。</small>
      {rows.map(row=><Entry row={row} key={row.revision}/>)}
      {error&&<p role="alert">{error}</p>}
      {next&&<button className="at-btn" disabled={busy} onClick={()=>void more()}>更早记录</button>}
    </div>
  </Modal>
}

function RecordDialog({point,page,close,saved}:{point:AtlasPoint,page:LearningPage,close:()=>void,saved:()=>void}){
  const last=page.current?.activity
  const canCorrect=last&&last.kind!=='clear'
  const [kind,choose]=useState<Activity['kind']>(last?'review':'lesson')
  const [rating,rate]=useState<Choice>('')
  const [source,cite]=useState('')
  const [date,plan]=useState('')
  const [note,write]=useState('')
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const [operationId]=useState(()=>crypto.randomUUID())
  const {toast}=useApp()
  const clear=kind==='clear'
  function switchKind(k:Activity['kind']){
    const prior=k==='correction'?last:null
    choose(k);rate(prior?.selfAssessment?.value??'');plan(prior?.reviewOn??'');write(prior?.note??'')
    fail('')
  }
  async function submit(e:FormEvent){
    e.preventDefault()
    if(busy)return
    const value=activity.safeParse({kind,source,...(clear?{}:{
      selfAssessment:rating?{value:rating,basis:'本人在知识图谱中选择「'+ratings[rating]+'」'}:undefined,
      reviewOn:date||undefined,note:note.trim()||undefined,
    })})
    if(!value.success){fail('请填写本次记录的实际来源或原因，并核对日期。');return}
    const {subjectId,chapterId,sectionId,id,version}=point
    const input:LearningInput={subjectId,chapterId,sectionId,id,version,expectedRevision:page.revision,
      operationId,confirmed:true,activity:value.data}
    wait(true);fail('')
    try{
      const receipt=await record(input)
      if(receipt.status!=='recorded')throw Error('记录已变化，请关闭后刷新图谱核对。')
      toast(clear?'已撤回当前状态，历史记录仍保留':'学习记录已保存')
      saved()
    }catch(e){fail(formatError(e))}finally{wait(false)}
  }
  return <Modal title="记录学习" close={()=>{if(!busy)close()}}>
    <form className="at-editor at-record" onSubmit={submit}>
      <p className="at-location">{point.title} · 讲解 v{point.version}</p>
      <fieldset disabled={busy}>
        <label>本次记录<select value={kind} onChange={e=>switchKind(e.target.value as Activity['kind'])}>
          <option value="lesson">新课</option><option value="review">复习</option>
          {canCorrect&&<><option value="correction">更正当前状态</option><option value="clear">撤回当前状态</option></>}
        </select></label>
        {!clear&&<>
          <div className="at-log-fields">
            <label>自评（可选）<select value={rating} onChange={e=>rate(e.target.value as Choice)}>
              <option value="">暂不自评</option>
              {Object.entries(ratings).map(([key,label])=><option key={key} value={key}>{label}</option>)}
            </select></label>
            <label>计划复习（可选）<input type="date" value={date} onChange={e=>plan(e.target.value)}/></label>
          </div>
          <label>私人笔记（可选）<textarea rows={2} maxLength={360} value={note} onChange={e=>write(e.target.value)}/></label>
        </>}
        <label>{clear||kind==='correction'?'更正或撤回原因':'记录来源'}<input required maxLength={360} value={source}
          placeholder={clear||kind==='correction'?'说明需要更正的地方':'例如，讲义第 12 页的课堂练习'} onChange={e=>cite(e.target.value)}/></label>
      </fieldset>
      <small>{clear?'仅撤回当前学习状态，不会删除历史或讲解。':'按本次实际情况记录。开启学习同步后，授权客户端可以查看最新自评和复习日期。记录不会改变成绩、创建任务或触发提醒。'}</small>
      {error&&<p role="alert">{error}</p>}
      <footer className="at-form-foot"><button type="button" className="at-btn" disabled={busy} onClick={close}>取消</button>
        <button className="at-btn fill" type="submit" disabled={busy||!source.trim()}>{busy?'保存中…':clear?'确认撤回':'保存记录'}</button></footer>
    </form>
  </Modal>
}

export function LearningCard({point,page,refresh}:{point:AtlasPoint,page:LearningPage,refresh:()=>void}){
  const [history,show]=useState(false)
  const [editing,edit]=useState(false)
  const row=page.current
  const date=row?.activity.reviewOn
  return <section className="at-learning" aria-label="本次学习状态">
    <div className="at-subhead">
      <h3><NotebookPen size={16}/>学习记录</h3>
      {row&&<button onClick={()=>show(true)}><History size={14}/>历史<ChevronRight size={13}/></button>}
    </div>
    {row?<><strong>{kinds[row.activity.kind]} · {label(row.activity)}</strong>
      <small>{formatDate(row.createdAt)} · {row.author==='agent'?'聊天同步':'本人记录'} · 对应稿 v{row.version}</small>
      {date&&<p className="at-log-date"><CalendarDays size={14}/>计划复习 {date}</p>}
      <p>{row.activity.source}</p></>:<p>还没有记录。阅读讲解不会自动记为学过。</p>}
    {page.staged?<p>有随稿提交的记录，请先处理待核实稿。</p>:
      <button className="at-btn" onClick={()=>edit(true)}><PencilLine size={15}/>记录学习</button>}
    {history&&<Journal id={point.id} page={page} close={()=>show(false)}/>}
    {editing&&<RecordDialog point={point} page={page} close={()=>edit(false)} saved={()=>{edit(false);refresh()}}/>}
  </section>
}
