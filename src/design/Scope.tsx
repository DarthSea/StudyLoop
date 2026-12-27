// <!-- Lucian UX/UI Prompt #031 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#031 -->
import {useState,useId,useRef,useEffect,useLayoutEffect,type CSSProperties} from 'react'
import {useApp} from '../context'
import {Book} from './Book'
import {archivedPaper} from '../model'
import {withinDays} from '../analytics'
import {subjectsFor,periods,type HomeScope} from './subjects'

export function Scope({value,apply,close}:{value:HomeScope;apply:(v:HomeScope)=>void;close:()=>void}){
  const {state}=useApp()
  const id=useId()
  const root=useRef<HTMLDivElement>(null)
  const btn=useRef<HTMLButtonElement>(null)
  const list=useRef<HTMLUListElement>(null)
  const timer=useRef(0),blur=useRef(0),delay=useRef(0)
  const typed=useRef('')
  const sources=[{id:'',name:'全部科目'},...subjectsFor(state)]
  const options=sources.map(s=>{
    const count=state.papers.filter(p=>(!s.id||p.subjectId===s.id)&&!archivedPaper(state,p)).length
    return {...s,code:s.id?Array.from(s.name.trim()).slice(0,2).join('').toUpperCase():'ALL',info:count+' 份试卷'}
  })
  const [sel,setSel]=useState(Math.max(0,options.findIndex(o=>o.id===value.subjectId)))
  const [days,setDays]=useState(value.days)
  const [act,setAct]=useState(sel)
  const [open,setOpen]=useState(false)
  const [saved,setSaved]=useState(false)
  const item=options[sel]??options[0]
  const total=state.attempts.filter(a=>(!item.id||a.snapshot.subject.id===item.id)&&withinDays(a.submittedAt??a.updatedAt,days))
  const flag=(o:typeof item)=>o.id?<span className="volume-flag"><Book subject={o} ordinal={options.indexOf(o)-1} small/></span>:
    <span className="u031-flag" style={{'--c':'var(--subject-one)'} as CSSProperties} aria-hidden="true">{o.code}</span>
  function expand(){setAct(sel);setOpen(true)}
  function collapse(refocus:boolean){setOpen(false);typed.current='';if(refocus)btn.current?.focus({preventScroll:true})}
  function choose(i:number){
    setSel(i)
    const v=btn.current?.querySelector('.u031-v')
    if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
      v?.animate([{transform:'translateY(8px)',opacity:0},{transform:'none',opacity:1}],{duration:380,easing:'cubic-bezier(.34,1.45,.64,1)'})
    collapse(true)
  }
  useLayoutEffect(()=>{if(open)list.current?.focus({preventScroll:true})},[open])
  useLayoutEffect(()=>{
    if(!open||!list.current)return
    const el=list.current, top=act*46+6
    if(top<el.scrollTop)el.scrollTop=top-6
    if(top+46>el.scrollTop+el.clientHeight)el.scrollTop=top+52-el.clientHeight
  },[act,open])
  useEffect(()=>{
    const away=(e:PointerEvent)=>{if(!root.current?.querySelector('.u031-f')?.contains(e.target as Node))collapse(false)}
    document.addEventListener('pointerdown',away)
    return ()=>{document.removeEventListener('pointerdown',away);clearTimeout(timer.current);clearTimeout(blur.current);clearTimeout(delay.current)}
  },[])
  return <div className={'ux u031'+(open?' is-open':'')} ref={root}>
    <p className="u031-h">学习范围</p>
    <div className="u031-f">
      <span className="u031-lab">筛选科目</span>
      <button className="u031-btn" type="button" ref={btn} aria-haspopup="listbox" aria-expanded={open} aria-controls={id}
        onClick={()=>open?collapse(true):expand()} onKeyDown={e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();expand()}}}>
        {flag(item)}
        <span className="u031-v"><b>{item.name}</b><small>{item.info}</small></span>
        <svg className="u031-car" viewBox="0 0 18 18" aria-hidden="true"><path d="M4.5 7l4.5 4.5L13.5 7"/></svg>
      </button>
      <ul className={'u031-list'+(open?' is-open':'')} role="listbox" tabIndex={-1} aria-label="筛选科目"
        ref={list} id={id} aria-hidden={!open} aria-activedescendant={id+'-'+act}
        onBlur={()=>{blur.current=window.setTimeout(()=>{if(!root.current?.contains(document.activeElement))collapse(false)},0)}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='ArrowDown'){e.preventDefault();setAct(Math.min(options.length-1,act+1))}
          else if(e.key==='ArrowUp'){e.preventDefault();setAct(Math.max(0,act-1))}
          else if(e.key==='Home'){e.preventDefault();setAct(0)}
          else if(e.key==='End'){e.preventDefault();setAct(options.length-1)}
          else if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(act)}
          else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();collapse(true)}
          else if(e.key==='Tab')collapse(false)
          else if(e.key.length===1){
            typed.current+=e.key.toLowerCase()
            clearTimeout(timer.current)
            timer.current=window.setTimeout(()=>typed.current='',600)
            const idx=options.findIndex(o=>o.name.toLowerCase().startsWith(typed.current)||o.code.toLowerCase().startsWith(typed.current))
            if(idx>=0)setAct(idx)
          }
        }}>
        <li className="u031-hl" role="presentation" aria-hidden="true" style={{'--i':act} as CSSProperties}/>
        {options.map((o,i)=><li className="u031-o" key={o.id} role="option" aria-selected={i===sel} id={id+'-'+i}
          onPointerMove={()=>{if(i!==act)setAct(i)}} onClick={()=>choose(i)}>
          {flag(o)}<span title={o.name}>{o.name}</span><small>{o.info}</small>
          <svg className="u031-ck" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 9.5l3.5 3.5L14 6"/></svg>
        </li>)}
      </ul>
    </div>
    <div className="u031-f">
      <span className="u031-lab">统计时间</span>
      <label className="u031-btn scope-period">
        <span className="u031-flag" style={{'--c':'var(--subject-four)'} as CSSProperties} aria-hidden="true">Σ</span>
        <span className="u031-v"><b>{periods.find(p=>p[0]===days)?.[1]}</b><small>{total.length} 份答卷，其中 {total.filter(a=>!a.submittedAt).length} 份作答中</small></span>
        <svg className="u031-car" viewBox="0 0 18 18" aria-hidden="true"><path d="M4.5 7l4.5 4.5L13.5 7"/></svg>
        <select aria-label="筛选时间范围" value={days} onChange={e=>setDays(e.target.value)}>
          {periods.map(([v,name])=><option key={v} value={v}>{name}</option>)}
        </select>
      </label>
    </div>
    <p className="scope-note">科目筛选整个首页。统计时间只影响学习数据和记录，保留全部待办。</p>
    <button className="u031-save" type="button" aria-live="polite" onClick={()=>{
      if(saved)return
      apply({subjectId:item.id,days})
      setSaved(true)
      delay.current=window.setTimeout(close,matchMedia('(prefers-reduced-motion:reduce)').matches?0:1400)
    }}>{saved?'已应用':'应用筛选'}</button>
  </div>
}
