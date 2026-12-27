// <!-- Lucian UX/UI Prompt #431 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#431 -->
import {useLayoutEffect,useRef,useState} from 'react'
import mount from './control-431.js'
import './lucian-431.css'
export function Calendar({initial,onChange}:{initial:string;onChange:(d:string)=>void}){
  const host=useRef<HTMLDivElement>(null),date=useRef(initial),pick=useRef(onChange)
  pick.current=onChange
  useLayoutEffect(()=>{
    const dispose=mount(host.current!,date.current,(day:string)=>pick.current(day))
    const dialog=host.current?.closest('dialog')
    if(dialog)dialog.scrollTop=dialog.scrollHeight
    return dispose
  },[])
  return <div className="ux u431" ref={host}/>
}
