import {useId,useLayoutEffect,useRef,type ReactNode} from 'react'
import {X,CalendarDays} from 'lucide-react'
import {Landscape} from '../design/Landscape'
import {Edition} from '../studio/Volumes'
import {Book} from '../design/Book'
import {useApp} from '../context'
import './base.css'
export function Dialog({title,close,children,size=''}:{title:string;close:()=>void;children:ReactNode;size?:string}){
  const ref=useRef<HTMLDialogElement>(null),id=useId()
  useLayoutEffect(()=>{
    const d=ref.current!,active=document.activeElement as HTMLElement|null
    d.showModal()
    return ()=>{d.close();if(active?.isConnected)active.focus({preventScroll:true})}
  },[])
  return <dialog className={'lab-dialog '+size} ref={ref} aria-labelledby={id} onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{if(e.target===ref.current)close()}}>
    <div><header className="dialog-heading"><h2 id={id}>{title}</h2><button className="icon" type="button" onClick={close} aria-label="关闭弹窗"><X size={19}/></button></header>
      <div className="dialog-body">{children}</div></div>
  </dialog>
}

export function Jacket({subject,name,large=false}:{subject?:string;name?:string;large?:boolean}){
  const {state}=useApp(),i=state.subjects.findIndex(s=>s.id===subject)
  if(!subject||(!name&&i<0))return null
  if(large)return <span className="record-jacket"><Edition subject={state.subjects[i]??{id:subject,name:name!}} ordinal={Math.max(i,0)}/></span>
  return <Book subject={state.subjects[i]??{id:subject,name:name!}} ordinal={Math.max(i,0)} small={!large}/>
}
export function Hero({title,summary,tag,children}:{title:string;summary:string;tag?:string;children?:ReactNode}){
  return <header className="morning heading-scene"><div className="panorama"><Landscape/></div>
    <div className="intro-lab"><div className="day-stamp"><CalendarDays size={15}/>{tag||new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})}</div>
      <h1>{title}</h1><p>{summary}</p></div><div className="heading-tools">{children}</div>
  </header>
}
export async function copyText(t:string){
  try{await navigator.clipboard.writeText(t);return true}catch{return false}
}
