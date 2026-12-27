// <!-- Lucian UX/UI Prompt #433 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#433 -->
import {useState,type ReactNode} from 'react'
import './lucian-433.css'

type Props={checked:boolean;change:(next:boolean)=>void;children:ReactNode}
export function Switch({checked,change,children,className='archive-option'}:Props & {className?:string}){
  const [pressed,press]=useState(false)
  const release=()=>press(false)
  return <div className={'ux u433 '+className}><div className="u433-g">
    <label className={'u433-row u433-sw-row'+(pressed?' is-press':'')}
      onPointerDown={e=>{if(e.button===0)press(true)}} onPointerUp={release} onPointerLeave={release} onPointerCancel={release}>
      {children}<input className="u433-in" type="checkbox" role="switch" checked={checked}
        onChange={e=>change(e.currentTarget.checked)} onKeyDown={e=>{if(e.key===' ')press(true)}} onKeyUp={release} onBlur={release}/>
      <span className="u433-sw" aria-hidden="true"/>
    </label>
  </div></div>
}
export {Switch as ArchiveSwitch}
export function TickMark({checked,change,children}:Props){
  return <label className="ux u433-row sync-consent">
    <input className="u433-in" type="checkbox" checked={checked} onChange={e=>change(e.currentTarget.checked)}/>
    <span className="u433-cb" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5.5 12.5 4 4 9-9.5"/></svg></span>
    {children}
  </label>
}
export function RadioChoice({name,checked,change,children}:Props & {name:string}){
  return <label className={'u433-row'+(checked?' on':'')}>
    <input className="u433-in" type="radio" name={name} checked={checked} onChange={e=>change(e.currentTarget.checked)}/>
    <span className="u433-rd" aria-hidden="true"/>
    {children}
  </label>
}
