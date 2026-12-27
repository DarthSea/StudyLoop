// <!-- Lucian UX/UI Prompt #308 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#308 -->
import {useState,useLayoutEffect,useRef,useId,type KeyboardEvent} from 'react'
import {Check,ChevronDown,Plus} from 'lucide-react'
import type {Scope} from '../model'
import {Book} from './Book'
import './lucian-308.css'
import './bookcase.css'

type Volume={subject:Scope;papers:number;chapters:number;ordinal:number}
type Props={items:Volume[];selected:string;choose:(id:string)=>void;add:()=>void}
function rects(root:HTMLElement){
  const rr=root.getBoundingClientRect(),k=root.offsetWidth/(rr.width||1)
  return Array.from(root.querySelectorAll<HTMLElement>('.u308-ph'),ph=>{
    const r=ph.getBoundingClientRect()
    return {ph,x:(r.left-rr.left)*k,y:(r.top-rr.top)*k,w:r.width*k,h:r.height*k}
  })
}

export function Bookcase({items,selected,choose,add}:Props){
  const [list,setList]=useState(false)
  const [expanded,setExpanded]=useState(false)
  const [cols,setCols]=useState(5)
  const box=useRef<HTMLElement>(null),grid=useRef<HTMLDivElement>(null)
  const before=useRef<ReturnType<typeof rects>>([])
  const running=useRef<Animation[]>([])
  const id=useId()
  useLayoutEffect(()=>{
    const root=grid.current!
    const sync=()=>setCols(Number(getComputedStyle(root).getPropertyValue('--cols'))||5)
    sync()
    const observer=new ResizeObserver(sync)
    observer.observe(root)
    return ()=>observer.disconnect()
  },[])
  const limit=cols>=4?cols:cols*2
  const active=items.findIndex(b=>b.subject.id===selected)
  const all=expanded||items.length<=limit
  const visible=all?items:items.slice(0,limit)
  if(!all&&active>=limit)visible[limit-1]=items[active]
  function switchView(next:boolean){
    if(list===next||!box.current)return
    before.current=rects(box.current)
    setList(next)
  }
  useLayoutEffect(()=>{
    const last=before.current
    before.current=[]
    if(!box.current||!last.length||matchMedia('(prefers-reduced-motion:reduce)').matches)return
    const animations=running.current
    rects(box.current).forEach((b,i)=>{
      const a=last[i]
      if(a?.ph!==b.ph||!b.w||!b.h)return
      const sx=a.w/b.w,sy=a.h/b.h
      animations.push(b.ph.animate([{
        transform:'translate('+(a.x-b.x)+'px,'+(a.y-b.y)+'px) scale('+sx+','+sy+')',
        borderRadius:(list?14/sx:10/sx)+'px'
      },{transform:'none'}],{duration:560,delay:i*25,easing:'cubic-bezier(.3,1.15,.4,1)',fill:'backwards'}))
      const text=b.ph.parentElement!.querySelector('.u308-tx')
      if(list&&text)animations.push(text.animate([{opacity:0,transform:'translateX(-10px)'},{opacity:1,transform:'none'}],{
        duration:320,delay:300+i*30,fill:'backwards'
      }))
    })
    return ()=>{animations.forEach(a=>a.cancel());animations.length=0}
  },[list])
  function move(e:KeyboardEvent<HTMLButtonElement>,pos:number){
    const rows=list?1:cols
    const jump:Record<string,number>={ArrowLeft:pos-1,ArrowRight:pos+1,ArrowDown:pos+rows,ArrowUp:pos-rows,Home:0,End:visible.length-1}
    if(!Object.hasOwn(jump,e.key)||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
    e.preventDefault()
    grid.current?.querySelectorAll('button')[Math.min(visible.length-1,Math.max(0,jump[e.key]))]?.focus()
  }
  return <section className={'ux u308 bookcase'+(list?' is-list':'')} ref={box} aria-label="科目书架">
    <div className="u308-hd">
      <div className="shelf-title"><h2>科目书架</h2><span>{items.length} 门</span></div>
      {!!items.length&&<div className="shelf-tools">
        {selected&&<button className="shelf-all" type="button" onClick={()=>choose('')}>全部科目</button>}
        <div className="u308-vs" role="group" aria-label="科目视图">
          <button className="u308-v" type="button" aria-pressed={!list} aria-label="封面视图" title="封面视图" onClick={()=>switchView(false)}><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg></button>
          <button className="u308-v" type="button" aria-pressed={list} aria-label="列表视图" title="列表视图" onClick={()=>switchView(true)}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12"/></svg></button>
        </div>
      </div>}
    </div>
    <div className="u308-g" ref={grid} id={id} role="group" aria-label="按科目筛选试卷">
      {visible.map(({subject:s,papers,chapters,ordinal},i)=>{
        const on=selected===s.id
        const meta=chapters+' 章 · '+papers+' 份试卷'
        return <button type="button" className="u308-it" key={s.id} aria-pressed={on} aria-controls="shelf-papers"
          aria-label={s.name+'，'+meta+(s.archived?'，已归档':'')} title={s.name+(on?' · 再次点击查看全部试卷':'')}
          onClick={()=>choose(on?'':s.id)} onKeyDown={e=>move(e,i)}>
          <span className="u308-ph">
            <Book subject={s} ordinal={ordinal}/>
          </span>
          <span className="u308-tx"><b>{s.name}</b><span>{meta}</span></span>
          <span className="shelf-total">{on&&<span className="shelf-tick"><Check size={11} strokeWidth={3}/></span>}{s.archived?'已归档 · ':''}{papers} 份试卷</span>
        </button>
      })}
    </div>
    {!items.length&&<button className="new-volume" onClick={add}><Plus size={17}/>创建第一门科目</button>}
    {items.length>limit&&<button className="shelf-expand" type="button" aria-expanded={expanded} aria-controls={id}
      onClick={()=>setExpanded(!expanded)}>{expanded?'收起书架':'展开全部 '+items.length+' 门科目'}<ChevronDown size={14}/></button>}
  </section>
}
