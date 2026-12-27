import type {State} from '../model'

// A subject might only be present in a historical snapshot after an archive or an import.
export function subjectsFor(state:State){
  const names=new Map(state.subjects.map(s=>[s.id,s.name]))
  for(const {snapshot:{subject}} of state.attempts){
    if(!names.has(subject.id))names.set(subject.id,subject.name)
  }
  return Array.from(names,([id,name])=>({id,name}))
}

export type HomeScope={subjectId:string;days:string}
export const emptyScope:HomeScope={subjectId:'',days:''}
export const periods=[['','全部时间'],['7','最近 7 天'],['30','最近 30 天'],['90','最近 90 天'],['365','最近一年']]

export function dayKey(d:Date) {
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export function daysFrom(d:Date,n:number) {
  const next=new Date(d)
  next.setDate(next.getDate()+n)
  return next
}

