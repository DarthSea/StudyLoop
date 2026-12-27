import {useState,type ReactNode} from 'react'
import {SlidersHorizontal} from 'lucide-react'
import type {StatsFilter} from '../model'
import {useApp} from '../context'
import {Book} from './Book'

export function FilterTray({filter,children}:{filter:StatsFilter;children:ReactNode}){
  const [expanded,show]=useState(false)
  const count=Object.values(filter).filter(Boolean).length
  return <div className="tray">
    <button className="tray-button" aria-expanded={expanded} aria-controls="book-options" onClick={()=>show(!expanded)}>
      <SlidersHorizontal size={15}/>{expanded?'收起筛选':'筛选'}{count?' · '+count:''}
    </button>
    <div id="book-options">{children}</div>
  </div>
}
export function Cover({subject}:{subject:string}){
  const {state}=useApp()
  const ordinal=state.subjects.findIndex(s=>s.id===subject)
  const item=state.subjects[ordinal]??state.attempts.find(a=>a.snapshot.subject.id===subject)?.snapshot.subject
  return <span className="book-cover" aria-hidden="true">{item&&<Book subject={item} ordinal={ordinal} small/>}</span>
}
