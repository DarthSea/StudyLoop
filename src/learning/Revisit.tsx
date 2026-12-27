import {useState} from 'react'
import {ArrowUpRight} from 'lucide-react'
import {useApp} from '../context'
import {RadioChoice,TickMark} from '../design/Choices'
import {Markdown,QuestionBody} from '../ui'
import {correctionsFor,formatError,id,latestGrade,now,optionsFor,type Correction} from '../model'
import {day,nextInterval,objectiveKey,type Miss} from './history'
import {Dialog,Jacket} from './Common'

export function Revisit({item,close}:{item:Miss;close:()=>void}){
  const {apply,toast,go}=useApp()
  const {attempt:a,q,result,previous}=item
  const {subject,chapter,exam}=a.snapshot
  const [answers,write]=useState<Record<string,string>>({}),[choices,pick]=useState<string[]>([])
  const [checked,check]=useState(false),[self,judge]=useState<boolean>(),[reflection,note]=useState(previous?.reflection?.slice(0,500)??'')
  const [busy,wait]=useState(false),[error,warn]=useState('')
  const options=optionsFor(q),key=objectiveKey(q,result?.correctAnswer),multiple=q.type==='multiple'
  const right=key?choices.join('')===key:self
  const streak=right?item.streak+1:0,delay=nextInterval(streak)
  const response=options.length?choices.join('、'):q.parts.length?q.parts.map(p=>'小问 '+p.id+'　'+(answers[p.id]?.trim()||'未答')).join('\n'):answers.body?.trim()
  const entered=options.length?!!choices.length:Object.values(answers).some(v=>v.trim())
  function toggle(value:string){
    if(multiple)pick(choices.includes(value)?choices.filter(x=>x!==value):[...choices,value].sort())
    else pick([value])
  }
  async function save(){
    if(!checked||!response||right===undefined||busy)return
    wait(true);warn('')
    const record:Correction={id:id(),attemptId:a.id,questionId:q.id,createdAt:now(),images:[],remindAt:day(delay),
      state:right?'待复习':'待订正',text:response,reflection:reflection.trim(),revisit:{gradingId:item.gradeId,correct:right,method:key?'key':'self',streak}}
    try{
      await apply(s=>{
        if(latestGrade(s,a.id)?.gradingId!==item.gradeId||correctionsFor(s,a.id,q.id).at(-1)?.id!==item.corrections.at(-1)?.id)
          throw Error('批改或订正已有更新，请重新打开这道题。')
        return {...s,corrections:[...s.corrections,record]}
      })
      close();toast(right?'已保存，下次复习在 '+record.remindAt+'。':'已记录错因，今天可以再练一次。')
    }catch(e){warn(formatError(e));wait(false)}
  }
  return <Dialog title="错题复习" close={()=>{if(!busy)close()}} size="wide">
    <div className="inline-intro"><Jacket subject={subject.id} name={subject.name}/><div><strong>{subject.name} · {chapter.name}</strong>
      <p>{exam.title} · 第 {item.index+1} 题</p></div><span className="pill amber">曾错 {item.count} 次</span></div>
    <div className="eyebrow">{checked?'核对本次作答':'先独立重做，再查看解析'}</div>
    <div className="revisit-body"><QuestionBody q={q}/></div>
    {!checked?<div className="stack">
      {options.length>0?<div role={multiple?'group':'radiogroup'} aria-label="重做选择题" className="ux choices">
        {options.map(o=>{
          const label=<span className="choice-detail"><b>{o.id}</b><Markdown text={o.text}/></span>
          return multiple?<TickMark key={o.id} checked={choices.includes(o.id)} change={()=>toggle(o.id)}>{label}</TickMark>:
            <RadioChoice key={o.id} name="revisit" checked={choices.includes(o.id)} change={()=>toggle(o.id)}>{label}</RadioChoice>
        })}
      </div>:q.parts.length?q.parts.map(part=><div className="stack" key={part.id}><Markdown text={part.prompt}/>
        <label className="field">小问 {part.id} 的重做答案<textarea value={answers[part.id]??''} maxLength={4000} rows={3}
          onChange={e=>write({...answers,[part.id]:e.target.value})}/></label></div>):
        <label className="field">我的重做答案<textarea maxLength={12000} rows={4} value={answers.body??''} onChange={e=>write({body:e.target.value})}/></label>}
      <button className="text-link" onClick={()=>go('review/'+a.id+'/'+q.id+'?grading='+item.gradeId)}>到原题手写或上传订正<ArrowUpRight size={15}/></button>
    </div>:<div className="review-reply stack">
      <div className="summary-row"><strong className={right===undefined?'':right?'right-answer':'error'}>{key?(right?'这次答对了':'这次还需巩固'):'对照原批改，自评本次作答'}</strong>
        <p className="answer-text">本次作答　{response}</p>
        {options.map(o=><div className="choice-detail" key={o.id}><b>{o.id}</b><Markdown text={o.text}/></div>)}
        {(result?.correctAnswer||q.answer)&&<><b>参考答案</b><Markdown text={result?.correctAnswer||q.answer||''}/></>}
        {q.parts.map(part=><div key={part.id}><b>小问 {part.id}</b><Markdown text={part.prompt}/>
          {part.answer&&<Markdown text={part.answer}/>}<Markdown text={result?.parts.find(x=>x.id===part.id)?.feedback||''}/></div>)}
        {(result?.explanation||result?.deductions||q.rubric)&&<><b>原批改与解析</b>
          <Markdown text={[result?.explanation,result?.deductions,q.rubric].filter(Boolean).join('\n\n')}/></>}
        {!key&&!result?.correctAnswer&&!q.answer&&!result?.explanation&&!q.rubric&&!q.parts.some(p=>p.answer)&&<p>没有可自动核对的答案。请先查阅原题和批改，无法判断时可稍后再练。</p>}
      </div>
      {!key&&<div className="seg" aria-label="自评本次作答"><button aria-pressed={self===false} onClick={()=>judge(false)}>仍需巩固</button>
        <button aria-pressed={self===true} onClick={()=>judge(true)}>已自行核对答对</button></div>}
      <label className="field">错因与提醒（可选）<textarea maxLength={500} rows={2} value={reflection} onChange={e=>note(e.target.value)} placeholder="下次遇到这类题，提醒自己…"/></label>
      {right!==undefined&&<p className="soft schedule-note">{right?'连续答对 '+streak+' 次，'+delay+' 天后再复习。':'这次仍需巩固，继续留在今天的复习列表。'}本次订正保存在当前设备。</p>}
    </div>}
    {error&&<p className="error" role="alert">{error}</p>}
    <div className="bar right"><button className="btn" disabled={busy} onClick={close}>取消</button>
      {checked?<button className="btn primary" disabled={busy||right===undefined} onClick={save}>保存复习结果</button>:
        <button className="btn primary" disabled={!entered} onClick={()=>check(true)}>核对答案</button>}</div>
  </Dialog>
}
