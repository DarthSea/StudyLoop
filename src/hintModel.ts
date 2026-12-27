import type { Answer, Attempt, Question } from './model'

export const stages=['关键条件','解题方法','中间步骤'] as const
export const numerals=['一','二','三'] as const
export const hintKey=(questionId:string,partId?:string)=>questionId+'/'+(partId??'')
export type Target={questionId:string;partId?:string}
export type HintEntry=NonNullable<Attempt['hintLog']>[string]
type Reader=Pick<Attempt,'hintLog'|'mode'|'submittedAt'|'deadline'>
type Piece=Question|Question['parts'][number]

export function progress(a:Reader,q:string,p?:string):HintEntry|undefined{
  return a.mode==='practice'&&!a.deadline?a.hintLog?.[hintKey(q,p)]:undefined
}
export const isRevealed=(a:Reader,q:string,p?:string)=>!!progress(a,q,p)?.revealedAt
export const canAsk=(a:Reader)=>a.mode==='practice'&&!a.submittedAt&&!a.deadline
export const reference=(piece:Piece|undefined)=>{
  const answer=piece?.answer?.trim()||''
  return /^(?:无|略|略。|暂无|未提供|答案略|自行作答|见解析|参考略|见上|同上|n\/a|[-—]+)$/i.test(answer)?'':answer
}
export const itemOf=(q:Question,p?:string):Piece|undefined=>p===undefined?(q.parts.length?undefined:q):q.parts.find(part=>part.id===p)

// Expose only the question side to a running exam. Retain the owner's original
// immutable library snapshot for grading, timed submission and old backups.
export function examQuestions(a:Attempt):Question[]{
  const list=a.snapshot.exam.questions
  if(a.submittedAt||canAsk(a))return list
  const mask=<T extends Piece>(item:T):T=>({...item,hints:undefined,answer:'',rubric:''})
  return list.map(q=>({...mask(q),parts:q.parts.map(mask)}))
}

export function validateHintLog(a:Attempt){
  if(!a.hintLog)return
  const questions=new Map(a.snapshot.exam.questions.map(q=>[q.id,q]))
  if(a.mode!=='practice'||a.deadline)throw Error('考试答卷不能携带练习提示记录。')
  for(const [path,entry] of Object.entries(a.hintLog)){
    const [qid,pid]=path.split('/')
    const q=questions.get(qid),item=q&&itemOf(q,pid||undefined)
    if(!item||(!entry.level&&!entry.revealedAt)||entry.revealedAt&&!reference(item))
      throw Error('提示记录与答卷题目、小问或参考解答不匹配。')
  }
}

export type HintAction={type:'level';level:number}|{type:'reveal';confirmed:true}
// Run inside the same IndexedDB transaction as ordinary answers. Never trust
// stale component state (a second tab may have submitted or revealed the item).
export function recordHint(a:Attempt,target:Target,action:HintAction,stamp:string):Attempt{
  if(!canAsk(a))throw Error('当前作答不能使用提示或提前查看解答。')
  const {questionId,partId}=target
  const q=a.snapshot.exam.questions.find(item=>item.id===questionId)
  const item=q&&itemOf(q,partId)
  if(!item)throw Error('未找到对应的题目或小问。')
  const path=hintKey(questionId,partId)
  const prior=a.hintLog?.[path]??{level:0}
  if(prior.revealedAt)throw Error('这一项已查看解答，不能继续作答。')
  let next:HintEntry
  if(action.type==='reveal'){
    if(!action.confirmed||!reference(item))throw Error('需要明确确认且本项有参考解答。')
    next={...prior,revealedAt:stamp}
  }else{
    const level=action.level
    if(!Number.isInteger(level)||level<1||level>3||level>prior.level+1)throw Error('请按顺序查看提示。')
    if(level<=prior.level)return a
    next={level}
  }
  return {...a,hintLog:{...a.hintLog,[path]:next},updatedAt:stamp,lastQuestionId:questionId}
}

// An edit to a sibling, a flag, or clearing the remaining work must not
// overwrite an early-revealed answer. All answer patches are immutable.
export function checkFrozen(a:Reader,qid:string,before:Answer,after:Answer){
  if(!a.hintLog)return
  if(isRevealed(a,qid)&&(before.text!==after.text||before.ink!==after.ink||before.selected!==after.selected||
    before.images!==after.images||before.parts!==after.parts))throw Error('本题已查看解答，作答已锁定。')
  for(const pid of new Set([...Object.keys(before.parts),...Object.keys(after.parts)])){
    if(isRevealed(a,qid,pid)&&before.parts[pid]!==after.parts[pid])throw Error('这道小问已锁定，原作答已保留。')
  }
}
export function assistance(a:Reader,q:string,p?:string){
  if(a.mode==='exam'||a.deadline)return '考试禁用提示'
  if(!a.hintLog&&a.submittedAt)return '未记录'
  const n=progress(a,q,p)?.level??0
  return n?numerals[n-1]+'级提示':'未用提示'
}
export function outcome(a:Reader,target:Target,answered:boolean){
  const entry=progress(a,target.questionId,target.partId)
  if(entry?.revealedAt)return '已看解答'
  if(!answered)return '未作答'
  if(a.submittedAt&&a.mode==='practice'&&!a.hintLog)return '已作答'
  return entry?.level?(a.submittedAt?'辅助完成':'辅助作答'):(a.submittedAt?'独立完成':'独立作答')
}
export function hintRows(a:Attempt){
  return a.snapshot.exam.questions.flatMap((q,index)=>{
    const answer=a.answers[q.id]
    return (q.parts.length?q.parts:[undefined]).map((part,k)=>{
      const field=part?answer?.parts[part.id]:answer
      const selected=['single','multiple','trueFalse'].includes(q.type)
      const answered=!!(selected?answer?.selected.length:field?.text.trim()||field?.images.length||field?.ink?.strokes.length)
      const target={questionId:q.id,partId:part?.id}
      const key=hintKey(q.id,part?.id)
      const label='第 '+(index+1)+' 题'+(part?' · 小问 '+(part.id.length>12?k+1:part.id):'')
      return {target,key,index,label,answered,status:outcome(a,target,answered),note:assistance(a,q.id,part?.id),
        level:progress(a,q.id,part?.id)?.level??0,marked:!!answer?.marked}
    })
  })
}
export function summary(a:Attempt){
  if(!a.hintLog&&a.submittedAt&&a.mode==='practice')return '历史答卷未记录提示使用情况'
  const rows=hintRows(a)
  if(a.mode==='exam'||a.deadline)return '考试模式已禁用提示'
  const count=(label:string)=>rows.filter(row=>row.status===label).length
  return a.submittedAt?'独立完成 '+count('独立完成')+' 项 · 辅助完成 '+count('辅助完成')+' 项 · 已看解答 '+count('已看解答')+' 项':
    '使用提示 '+rows.filter(row=>row.level>0).length+' 项 · 提前查看解答 '+count('已看解答')+' 项'
}
export function hintReport(a:Attempt){
  return ['StudyLoop · 作答记录',a.snapshot.exam.title+' · '+(a.mode==='exam'?'考试':'练习')+' · '+(a.submittedAt?'已交卷':'未交卷'),
    summary(a),'按每一项的最高使用等级记录。使用提示不扣分，完成状态不代表正确率。','',
    ...hintRows(a).map(row=>[row.label,row.note,row.status,row.marked?'待检查':''].filter(Boolean).join('　'))].join('\r\n')
}
