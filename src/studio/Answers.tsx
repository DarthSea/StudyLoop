// <!-- Lucian UX/UI Prompt #015 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#015 -->
import {useLayoutEffect,useRef,type KeyboardEvent} from 'react'
import {Check} from 'lucide-react'
import {optionsFor,type Question} from '../model'
import {Markdown} from '../ui'
import './lucian-015.css'

type Props={item:Question;selected:string[];disabled:boolean;choose:(id:string)=>void}
export function Answers({item,selected,disabled,choose}:Props){
 const group=useRef<HTMLDivElement>(null)
 const frame=useRef<HTMLSpanElement>(null)
 const choices=optionsFor(item)
 const multiple=item.type==='multiple'
 const value=multiple?'':selected[0]
 useLayoutEffect(()=>{
   const root=group.current,marker=frame.current
   if(!root||!marker)return
   const place=(instant:boolean)=>{
     const row=root.querySelector<HTMLElement>('[aria-checked=true]')
     if(!row){marker.hidden=true;return}
     const reset=instant||marker.hidden||matchMedia('(prefers-reduced-motion:reduce)').matches
     if(reset)marker.style.transition='none'
     marker.hidden=false
     marker.style.top=row.offsetTop+'px'
     marker.style.height=row.offsetHeight+'px'
     if(reset){void marker.offsetWidth;marker.style.transition=''}
   }
   place(false)
   const observer=new ResizeObserver(()=>place(true))
   root.querySelectorAll('.u015-opt').forEach(o=>observer.observe(o))
   return ()=>observer.disconnect()
 },[value,item.id])
 function arrow(e:KeyboardEvent<HTMLButtonElement>,i:number){
   if(disabled||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return
   const delta=e.key==='ArrowDown'||e.key==='ArrowRight'?1:e.key==='ArrowUp'||e.key==='ArrowLeft'?-1:0
   if(!delta)return
   e.preventDefault()
   e.stopPropagation()
   const n=(i+delta+choices.length)%choices.length
   if(!multiple)choose(choices[n].id)
   group.current?.querySelectorAll<HTMLButtonElement>('button')[n]?.focus()
 }
 return <div className="ux u015 room-answers" data-multiple={multiple}>
   <div className="u015-grp choice-list" ref={group} role={multiple?'group':'radiogroup'} aria-label={multiple?'题目选项，可多选':'题目选项'}>
     {choices.map((option,i)=>{
       const active=selected.includes(option.id)
       return <button className={'choice u015-opt'+(active?' chosen':'')} key={option.id} type="button"
         role={multiple?undefined:'radio'} aria-pressed={multiple?active:undefined} aria-checked={multiple?undefined:active}
         tabIndex={multiple||active||!selected.length&&i===0?0:-1}
         onClick={()=>choose(option.id)} disabled={disabled} onKeyDown={e=>arrow(e,i)}>
         <span className="u015-dot" aria-hidden="true">{multiple&&active&&<Check size={15}/>}</span>
         <span className="u015-ic">{option.id}</span>
         <span className="u015-txt"><Markdown text={option.text}/></span>
       </button>
     })}
     {!multiple&&<span ref={frame} className="u015-frame" aria-hidden="true" hidden/>}
   </div>
 </div>
}
