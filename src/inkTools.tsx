import { useEffect, useRef, useState } from 'react'
import { Eraser, Hand, PenLine, Redo2, Undo2 } from 'lucide-react'
import { colors, defaultPen, type Paper, type Pen } from './ink'

import { Switch } from './design/Choices'
import { inkDemo } from './reviewProtocol'

const touchKey='studyloop-finger-ink'
const preferences=()=>inkDemo ? sessionStorage : localStorage

type History = {undo:()=>void;redo:()=>void;canUndo:boolean;canRedo:boolean;key:string}
const empty:History={undo:()=>{},redo:()=>{},canUndo:false,canRedo:false,key:''}
export function useInkTools() {
  const [pen,setPen]=useState<Pen>(defaultPen)
  const [finger,enableFinger]=useState(()=>{
    try{return preferences().getItem(touchKey)==='1'}catch{return false}
  })
  const setFinger=(next:boolean)=>{
    window.dispatchEvent(new Event('studyloop-flush'))
    enableFinger(next)
    if(next && pen.tool==='hand')setPen(prev=>({...prev,tool:'pen'}))
    try{preferences().setItem(touchKey,next?'1':'0')}catch{ /* usable without storage */ }
  }
  const [history,setHistory]=useState<History>(empty)
  const active=useRef(empty)
  const focus=(entry:History)=>{
    active.current=entry
    setHistory(prev=>prev.key===entry.key && prev.canRedo===entry.canRedo && prev.canUndo===entry.canUndo ? prev : entry)
  }
  const blur=(key:string)=>{if(active.current.key===key) focus(empty)}
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if ((!e.ctrlKey && !e.metaKey) || e.isComposing || e.altKey || document.querySelector('dialog[open]') ||
        (e.target as Element)?.closest?.('textarea,input,select,[contenteditable]')) return
      const name=e.key.toLowerCase()
      if (!active.current.key || (name!=='z' && name!=='y')) return
      e.preventDefault()
      if(name==='y'||e.shiftKey) active.current.redo()
      else active.current.undo()
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
  return {pen,setPen,focus,blur,active,history,finger,setFinger}
}
export type InkTools = ReturnType<typeof useInkTools>
export function InkToolbar({tools}:{tools:InkTools}) {
  const {pen,setPen,history,active}=tools
  const patch=(v:Partial<Pen>)=>setPen(prev=>({...prev,...v}))
  const names={black:'黑色',blue:'蓝色',red:'红色'}
  return <><div className="ink-toolbar" role="group" aria-label="手写工具">
    <button title="钢笔" aria-label="钢笔" aria-pressed={pen.tool==='pen'} onClick={()=>patch({tool:'pen'})}><PenLine size={17}/><span className="ink-tool-name">钢笔</span></button>
    <button title="橡皮擦 · 整笔擦除" aria-label="橡皮擦" aria-pressed={pen.tool==='eraser'} onClick={()=>patch({tool:'eraser'})}><Eraser size={17}/><span className="ink-tool-name">橡皮</span></button>
    <button title="拖动试卷" aria-label="拖动试卷" aria-pressed={pen.tool==='hand'} onClick={()=>patch({tool:'hand'})}><Hand size={16}/><span className="ink-tool-name">拖动</span></button>
    <i/>
    <button title="撤销 Ctrl+Z" aria-label="撤销笔迹" disabled={!history.canUndo} onClick={()=>active.current.undo()}><Undo2 size={16}/></button>
    <button title="重做 Ctrl+Y" aria-label="重做笔迹" disabled={!history.canRedo} onClick={()=>active.current.redo()}><Redo2 size={16}/></button>
    <i/>
    {(Object.keys(colors) as Array<Pen['color']>).map(color=><button className="ink-color" key={color} title={names[color]} aria-label={names[color]+'钢笔'}
      aria-pressed={pen.color===color && pen.tool==='pen'} onClick={()=>patch({tool:'pen',color})}>
      <span aria-hidden="true">{names[color][0]}</span>
    </button>)}
    <select aria-label="笔画粗细" title="笔画粗细" value={pen.size} onChange={e=>patch({tool:'pen',size:Number(e.target.value)})}>
      <option value="1.6">细笔</option><option value="2.6">中笔</option><option value="4.2">粗笔</option>
    </select>
    <select aria-label="答题纸" title="答题纸" value={pen.paper} onChange={e=>patch({paper:e.target.value as Paper})}>
      <option value="rule">横线</option><option value="dot">点阵</option><option value="grid">方格</option><option value="white">白纸</option>
    </select>
  </div>
  <Switch className="finger-switch" checked={tools.finger} change={tools.setFinger}>手指书写</Switch>
  </>
}
