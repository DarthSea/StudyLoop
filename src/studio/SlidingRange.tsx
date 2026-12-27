// <!-- Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039 -->
import {useLayoutEffect,useRef} from 'react'
import './lucian-039.css'

type Props={label:string;items:string[];current:number;choose:(next:number)=>void;panelId:string;rows:string}
const reduced=()=>matchMedia('(prefers-reduced-motion:reduce)').matches
export function SlidingRange({label,items,current,choose,panelId,rows}:Props){
  const bar=useRef<HTMLDivElement>(null)
  const pill=useRef<HTMLSpanElement>(null)
  const previous=useRef(current)
  const move=(animate:boolean)=>{
    const node=bar.current?.querySelector<HTMLElement>('[aria-selected=true]'),shell=pill.current
    if(!node||!shell)return
    if(!animate)shell.style.transition='none'
    shell.style.setProperty('--x',node.offsetLeft+'px')
    shell.style.setProperty('--w',node.offsetWidth+'px')
    if(!animate){void shell.offsetWidth;shell.style.transition=''}
  }
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(()=>move(false))
    if(bar.current)observer.observe(bar.current)
    return ()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{
    const was=previous.current
    previous.current=current
    move(was!==current&&!reduced())
    if(was===current||reduced())return
    const box=document.getElementById(panelId)
    if(!box)return
    const dir=current>was?1:-1
    const animations:Animation[]=[]
    // Never duplicate active inputs, dialog IDs or task controls. Animate only the incoming visible rows.
    for(const [i,row] of Array.from(box.querySelectorAll<HTMLElement>(rows)).slice(0,8).entries()){
      const delay=45*i
      if(row.getBoundingClientRect().top>innerHeight)continue
      animations.push(row.animate([{transform:'translateX('+(dir*70)+'%)'},{transform:'none'}],{
        fill:'backwards',delay,duration:550,easing:getComputedStyle(row).getPropertyValue('--ux-spring').trim()||'cubic-bezier(.34,1.45,.64,1)'}))
      animations.push(row.animate([{opacity:0},{opacity:1}],{fill:'backwards',delay,duration:350,easing:'cubic-bezier(.2,.8,.2,1)'}))
    }
    return ()=>animations.forEach(a=>a.cancel())
  },[current,rows,panelId])
  return <div className="ux u039 scope-switch">
   <div className="u039-tabs" role="tablist" aria-label={label} ref={bar}>
    <span aria-hidden="true" className="u039-pill" ref={pill}/>
    {items.map((s,i)=><button key={i} type="button" role="tab" aria-selected={current===i} aria-controls={panelId}
      className="u039-tab" tabIndex={current===i?0:-1} onClick={()=>choose(i)} onKeyDown={e=>{
        const next=e.key==='ArrowRight'?(i+1)%items.length:e.key==='ArrowLeft'?(i+items.length-1)%items.length:e.key==='Home'?0:e.key==='End'?items.length-1:-1
        if(next<0||e.nativeEvent.isComposing)return
        e.preventDefault()
        choose(next);bar.current?.querySelectorAll('button')[next]?.focus()
      }}>{s}</button>)}
   </div>
  </div>
}
