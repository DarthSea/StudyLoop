// <!-- Lucian UX/UI Prompt #437 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#437 -->
import {useEffect,useId,useRef} from 'react'
import {ArrowDownToLine,Pencil} from 'lucide-react'
import './lucian-437.css'

type Props={name:string;download:()=>void;edit:()=>void}
export function PaperTools({name,download,edit}:Props){
  const root=useRef<HTMLDivElement>(null)
  const id=useId()
  const controls=[{label:'下载题目',tip:'下载题目 JSON',Icon:ArrowDownToLine,run:download},{label:'管理',tip:'管理试卷',Icon:Pencil,run:edit}]
  useEffect(()=>{
    const el=root.current!
    const tip=el.querySelector<HTMLElement>('.u437-tip')!,text=el.querySelector<HTMLElement>('.u437-tl')!
    let cur:HTMLButtonElement|null=null,muted:HTMLButtonElement|null=null,openT=0,closeT=0,lastClose=0
    const controller=new AbortController(),options={signal:controller.signal}
    function place(b:HTMLButtonElement){
      const rr=el.getBoundingClientRect(),br=b.getBoundingClientRect(),k=rr.width/el.offsetWidth||1
      const cx=(br.left-rr.left+br.width/2)/k,top=(br.top-rr.top)/k,w=tip.offsetWidth,h=tip.offsetHeight
      const x=Math.max((8-rr.left)/k,Math.min((innerWidth-8-rr.left)/k-w,cx-w/2))
      tip.style.setProperty('--x',x.toFixed(1)+'px')
      tip.style.setProperty('--y',(top-h-10).toFixed(1)+'px')
      tip.style.setProperty('--ax',(cx-x).toFixed(1)+'px')
    }
    function show(b:HTMLButtonElement,glide:boolean){
      text.textContent=b.dataset.tip!
      tip.classList.toggle('is-glide',glide)
      place(b)
      cur?.removeAttribute('aria-describedby')
      cur?.classList.remove('is-on')
      cur=b
      b.setAttribute('aria-describedby',tip.id)
      b.classList.add('is-on')
      tip.classList.add('is-on')
      tip.removeAttribute('aria-hidden')
    }
    function hide(){
      clearTimeout(openT)
      if(!cur)return
      cur.removeAttribute('aria-describedby')
      cur.classList.remove('is-on')
      cur=null
      tip.classList.remove('is-on')
      tip.setAttribute('aria-hidden','true')
      lastClose=Date.now()
    }
    function want(b:HTMLButtonElement){
      if(b===muted)return
      clearTimeout(closeT);clearTimeout(openT)
      if(cur===b)return
      if(cur||Date.now()-lastClose<300)show(b,!!cur)
      else openT=window.setTimeout(()=>show(b,false),400)
    }
    function unwant(b:HTMLButtonElement){
      if(muted===b)muted=null
      clearTimeout(openT);clearTimeout(closeT)
      closeT=window.setTimeout(hide,100)
    }
    el.querySelectorAll<HTMLButtonElement>('.u437-b').forEach(b=>{
      b.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch')want(b)},options)
      b.addEventListener('pointerleave',()=>unwant(b),options)
      b.addEventListener('focus',()=>{if(b.matches(':focus-visible'))want(b)},options)
      b.addEventListener('blur',()=>unwant(b),options)
      b.addEventListener('pointerdown',()=>{muted=b;hide()},options)
      b.addEventListener('click',hide,options)
    })
    el.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&cur){e.preventDefault();e.stopPropagation();muted=cur;hide()}
    },options)
    return ()=>{controller.abort();clearTimeout(openT);clearTimeout(closeT)}
  },[])
  return <div className="ux u437 paper-tools" ref={root}>
    <div className="u437-bar" role="group" aria-label={name+' 的试卷工具'}>
      {controls.map(({label,tip,Icon,run})=><button type="button" key={label} className="u437-b" aria-label={label+' '+name} data-tip={tip} onClick={run}><Icon size={19} aria-hidden="true"/></button>)}
    </div>
    <div className="u437-tip" role="tooltip" aria-hidden="true" id={id}>
      <div className="u437-in"><span className="u437-tl"/><i className="u437-ar"/></div>
    </div>
  </div>
}
