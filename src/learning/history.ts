import {learningRows,qIdentity,type Row} from '../analytics'
import {allFilters,isAnswered,latestGrade,optionsFor,type Question,type State,type Attempt,type Answer,type Correction} from '../model'
import {dayKey,daysFrom} from '../design/subjects'
import {completed,type Task} from './plan'
export const day=(offset=0)=>dayKey(daysFrom(new Date(),offset))
export const dayLabel=(d:string)=>d===day()?'今天':d===day(1)?'明天':d<day()?'已到期':d.slice(5)
export const shorten=(s:string,n=90)=>s.length>n?Array.from(s).slice(0,n).join('')+'…':s
export function gradeType(state:State,a:Attempt){
  const grade=latestGrade(state,a.id)
  if(grade)return a.delivery?.phase==='graded'&&a.delivery.gradingId===grade.gradingId?'云端已归档':'本机已归档'
  if(a.delivery?.phase==='failed')return '同步未完成'
  if(a.delivery?.phase==='sent')return '待回执'
  if(a.delivery?.synced)return '已同步答卷'
  return '待批改'
}
function sameQuestion(a:Question,b:Question){
  // Compare original image strings in place instead of duplicating them as map keys.
  const shape=(q:Question)=>JSON.stringify([q.type,q.options,q.parts.map(p=>[p.id,p.prompt]),q.graph])
  return a.prompt===b.prompt&&a.media.length===b.media.length&&a.media.every((img,i)=>img.dataUrl===b.media[i].dataUrl)&&shape(a)===shape(b)
}
export type Miss=Row&{
  key:string;index:number;gradeId:string;reviews:Correction[];previous?:Correction;due:string;count:number;streak:number
}
export function reviewQueue(state:State){
  const groups=new Map<string,{row:Row;count:number}[]>()
  const rows=learningRows(state,allFilters).filter(r=>r.result&&r.attempt.submittedAt)
    .sort((a,b)=>a.attempt.submittedAt!.localeCompare(b.attempt.submittedAt!))
  for(const row of rows){
    const k=qIdentity(row.attempt,row.q),variants=groups.get(k)??[]
    const found=variants.find(v=>sameQuestion(v.row.q,row.q))
    if(found){found.row=row;found.count+=Number(row.wrong)}
    else variants.push({row,count:Number(row.wrong)})
    groups.set(k,variants)
  }
  const items:Miss[]=[]
  for(const variants of groups.values())for(const {row,count} of variants){
    if(!row.wrong)continue
    const {attempt,q,corrections}=row
    const gradeId=latestGrade(state,attempt.id)!.gradingId
    const valid=corrections.filter(c=>!c.revisit||c.revisit.gradingId===gradeId)
    const previous=valid.at(-1)
    if(previous?.state==='已掌握'&&!previous.remindAt)continue
    const reviews=valid.filter(c=>c.revisit)
    const streak=reviews.at(-1)?.revisit?.streak??0
    const key=attempt.id+'/'+q.id
    const index=attempt.snapshot.exam.questions.findIndex(item=>item.id===q.id)
    items.push({...row,key,index,gradeId,count,reviews,previous,streak,due:previous?.remindAt??day()})
  }
  return items.sort((a,b)=>a.due.localeCompare(b.due)||b.count-a.count||b.attempt.updatedAt.localeCompare(a.attempt.updatedAt))
}
// Only an explicit, unambiguous choice key can be machine-checked. Never infer a grade from prose.
export function objectiveKey(q:Question,answer:string|undefined){
  const choices=optionsFor(q)
  if(!choices.length)return null
  function parse(s?:string){
    if(!s)return null
    const value=s.trim().toUpperCase().replace(/^(?:答案|参考答案|正确答案)\s*[:：]\s*/,'')
    if(!/^[A-Z](?:[\s,，、]*[A-Z])*$/.test(value))return null
    const ids=value.replace(/[\s,，、]/g,'').split('').sort()
    if(q.type!=='multiple'&&ids.length!==1||new Set(ids).size!==ids.length||ids.some(id=>!choices.some(o=>o.id===id)))return null
    return ids.join('')
  }
  const official=parse(q.answer),graded=parse(answer)
  if(official&&graded&&official!==graded)return null
  if(answer?.trim()&&!graded)return null
  return graded||official
}
export const nextInterval=(streak:number)=>streak?[1,3,7,14][Math.min(3,streak-1)]:0
const hasWork=(a?:Answer)=>isAnswered(a)||!!a?.ink?.strokes.length||Object.values(a?.parts??{}).some(p=>p.ink?.strokes.length)
const responses=(a?:Answer)=>{
  if(!a)return ''
  const summarize=(x:{text:string;images:unknown[];ink?:{strokes:unknown[]}})=>[shorten(x.text.trim(),180),x.images.length||x.ink?.strokes.length?'[含手写或图片，未附原图]':''].filter(Boolean).join(' ')
  return [a.selected.join('、'),summarize(a),...Object.entries(a.parts).map(([k,p])=>summarize(p)?'小问 '+k+' '+summarize(p):'')].filter(Boolean).join(' ')
}
export type Entry={id:string;title:string;subject?:string;name:string;chapter:string;url?:string;attempt?:Attempt;task?:Task;done:number;count:number;next:string;route:string}
export function resumePool(state:State,tasks:Task[]){
  const entries:Entry[]=[]
  const pending=tasks.filter(t=>!completed(t)&&!t.fields.archived)
  const drafts=state.attempts.filter(a=>!a.submittedAt).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
  for(const a of drafts){
    const task=pending.find(t=>t.link===a.taskLink)
    const {subject,chapter,exam}=a.snapshot
    const done=exam.questions.filter(q=>hasWork(a.answers[q.id])).length
    const last=exam.questions.findIndex(q=>q.id===a.lastQuestionId)
    const firstBlank=exam.questions.findIndex(q=>!hasWork(a.answers[q.id]))
    const next=firstBlank===-1?'检查已填写的答案，确认后交卷。':
      (last===firstBlank?'':'首道未答题为第 '+(firstBlank+1)+' 题 · ')+shorten(exam.questions[firstBlank].prompt)
    entries.push({id:'draft-'+a.id,attempt:a,task,title:task?.fields.title??exam.title,subject:subject.id,name:subject.name,chapter:chapter.name,
      done,count:exam.questions.length,url:a.chatSource?.url??task?.fields.sourceChatUrl,
      next:(last>=0?'上次停在第 '+(last+1)+' 题'+(last===firstBlank?' · ':'。'):'')+next,route:'attempt/'+a.id})
  }
  for(const t of pending){
    if(entries.some(e=>e.task?.id===t.id))continue
    const f=t.fields
    const paper=state.papers.find(p=>p.id===f.examId)
    entries.push({id:'task-'+t.id,title:f.title,task:t,subject:f.subjectId,name:f.subjectName??'学习任务',chapter:f.chapterName??'',url:f.sourceChatUrl,
      done:0,count:paper?.questions.length??0,next:f.examId?'从任务进入关联试卷。':'打开计划，继续这项任务。',route:'tasks/'+t.id})
  }
  return entries
}
export function handoffText(entry:Entry,includeAnswers:boolean){
  const {task,attempt:a}=entry
  const q=a?.snapshot.exam.questions??[]
  const lines=['StudyLoop · 学习接力',[entry.name,entry.chapter].filter(Boolean).join(' · ')]
  if(task)lines.push('任务　'+task.fields.title+'（'+task.fields.due+' 到期）')
  if(a)lines.push('试卷　'+a.snapshot.exam.title+'，已动笔 '+entry.done+' / '+entry.count+' 题。')
  else if(task?.fields.examTitle)lines.push('试卷　'+task.fields.examTitle)
  lines.push('下一步　'+entry.next)
  if(a&&includeAnswers){
    for(const [i,item] of q.entries()){
      const x=responses(a.answers[item.id])
      if(!x)continue
      const line='第 '+(i+1)+' 题　'+shorten(item.prompt,100)+'\n我的作答　'+shorten(x,460)
      if(lines.join('\n').length+line.length>5680){lines.push('其余作答已省略。');break}
      lines.push(line)
    }
  }
  return lines.join('\n')
}
