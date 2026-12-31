// <!-- Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435 -->
import {useCallback,useLayoutEffect,useRef} from 'react'
import './lucian-435.css'
import './toasts.css'

type ToastNotice=(message:string,error?:boolean)=>void
type Item={
  el:HTMLDivElement;button:HTMLButtonElement;timer:number;since:number;left:number;
  animation?:Animation;gone?:boolean;dx:number;v:number
}
const reduced=()=>matchMedia('(prefers-reduced-motion:reduce)').matches

// Bind feedback to confirmed app events only. No simulated saves or implicit rollback.
export function useNotifications(ready:boolean, writing:boolean){
  const clearSuccess=useRef<() => void>(()=>{})
  useLayoutEffect(()=>{
    if(writing)clearSuccess.current()
  },[writing])
  const ref=useRef<HTMLElement>(null)
  const push=useRef<ToastNotice>(()=>{})
  const notify=useCallback<ToastNotice>((message,error)=>push.current(message,error),[])
  useLayoutEffect(()=>{
    if(!ready)return
    const rg=ref.current!
    const listeners=new AbortController(),options={signal:listeners.signal}
    const items:Item[]=[]
    const live=()=>items.filter(t=>!t.gone)
    let open=false,leave=0
    let restore:HTMLElement|null=null
    function layout(){
      let offset=0
      const set=live().reverse()
      for(const [i,t] of set.entries()){
        const node=t.el
        node.style.setProperty('--y',(open?-offset:-i*11)+'px')
        node.style.setProperty('--s',(open?1:1-i*.055).toFixed(3))
        node.style.setProperty('--o',i<3?'1':'0')
        node.style.zIndex=String(20-i)
        node.classList.toggle('is-back',!open&&i>0)
        offset+=node.offsetHeight+8
      }
      rg.style.height=!set.length?'0px':(open&&set.length>1?offset-8:set[0].el.offsetHeight+20)+'px'
    }
    const resize=new ResizeObserver(layout)
    function timer(t:Item){
      clearTimeout(t.timer)
      t.since=Date.now()
      if(!open)t.timer=window.setTimeout(()=>dismiss(t),t.left)
    }
    function dismiss(t:Item,dir=0,quiet=false){
      if(t.gone)return
      t.gone=true
      clearTimeout(t.timer)
      const el=t.el
      if(el.contains(document.activeElement)){
        const other=live().at(-1)
        ;(other?.button??(restore?.isConnected?restore:document.getElementById('show-sidebar')))?.focus({preventScroll:true})
      }
      el.style.pointerEvents='none'
      el.inert=true
      resize.unobserve(el)
      function done(){
        el.remove()
        const i=items.indexOf(t)
        if(i>=0)items.splice(i,1)
        if(!live().length){open=false;rg.classList.remove('is-paused')}
      }
      layout()
      if(reduced()||!el.animate){done();return}
      const y=el.style.getPropertyValue('--y')||'0px',s=el.style.getPropertyValue('--s')||'1'
      if(dir){
        const dist=380,v=Math.max(1.2,Math.abs(t.v))
        el.classList.add('is-drag')
        t.animation=el.animate([{transform:'translate3d('+t.dx+'px,'+y+',0) scale('+s+')',opacity:1},
          {transform:'translate3d('+dir*dist+'px,'+y+',0) scale('+s+') rotate('+dir*6+'deg)',opacity:0}],
          {duration:Math.max(120,Math.min(180,dist/v)),easing:'cubic-bezier(.16,1,.3,1)',fill:'forwards'})
      }else{
        t.animation=el.animate([{opacity:quiet?0:1},{transform:'translate3d(0,calc('+y+' + 14px),0) scale('+(Number(s)*.94)+')',opacity:0}],
          {duration:160,easing:'cubic-bezier(.16,1,.3,1)',fill:'forwards'})
      }
      t.animation.onfinish=done
    }
    function swipe(t:Item){
      const el=t.el
      const scale=()=>rg.getBoundingClientRect().width/rg.offsetWidth||1
      let on=false,x0=0,last:number[][]=[]
      el.onpointerdown=e=>{
        if(e.button!==0||(e.target as Element).closest('button')||t.gone)return
        on=true;x0=e.clientX;t.dx=t.v=0
        last=[[x0,e.timeStamp]]
        el.classList.add('is-drag')
        try{el.setPointerCapture(e.pointerId)}catch{/* Unsupported capture. */}
      }
      el.onpointermove=e=>{
        if(!on)return
        t.dx=(e.clientX-x0)/scale()
        last.push([e.clientX,e.timeStamp])
        if(last.length>5)last.shift()
        el.style.setProperty('--x',t.dx.toFixed(1)+'px')
        el.style.opacity=String(Math.max(.35,1-Math.abs(t.dx)/320))
      }
      el.onpointerup=el.onpointercancel=()=>{
        if(!on)return
        on=false
        const a=last[0],b=last[last.length-1]
        t.v=b[1]>a[1]?(b[0]-a[0])/scale()/(b[1]-a[1]):0
        el.style.opacity=''
        if(Math.abs(t.dx)>80||Math.abs(t.v)>.6){dismiss(t,(Math.abs(t.v)>.6?t.v:t.dx)>0?1:-1);return}
        el.classList.remove('is-drag')
        el.style.setProperty('--x','0px')
        t.dx=0
      }
    }
    // A confirmation from the preceding page must not cover the writing surface.
    clearSuccess.current=()=>{for(const item of live())if(!item.el.classList.contains('is-error'))dismiss(item,0,true)}
    push.current=(message,error=false)=>{
      if(!rg.contains(document.activeElement))restore=document.activeElement as HTMLElement|null
      const el=document.createElement('div')
      el.className='u435-t'+(error?' is-error':'')
      el.setAttribute('role',error?'alert':'status')
      el.innerHTML='<span class="u435-ic" aria-hidden="true"><span class="ok"><svg viewBox="0 0 24 24"><path d="m6 12.5 4 4 8-9"/></svg></span></span>'+
        '<span class="u435-tx"><b></b></span><button type="button" class="u435-x" aria-label="关闭提示"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button><span class="u435-pb" aria-hidden="true"><i></i></span>'
      if(error)el.querySelector('path')!.setAttribute('d','M12 5v9M12 18v1')
      el.querySelector('b')!.textContent=message
      const button=el.querySelector('button')!
      const t:Item={el,button,timer:0,since:0,left:error?8500:4500,dx:0,v:0}
      el.querySelector('i')!.style.animationDuration=t.left+'ms'
      button.onclick=()=>dismiss(t)
      swipe(t)
      items.push(t)
      if(!reduced()){
        el.classList.add('is-in')
        el.style.setProperty('--y','84px')
        el.style.setProperty('--s','.9')
        el.style.setProperty('--o','0')
        el.style.transition='none'
        rg.appendChild(el)
        void el.offsetWidth
        el.style.transition=''
      }else rg.appendChild(el)
      timer(t)
      const shown=live()
      if(shown.length>3)dismiss(shown[0],0,true)
      resize.observe(el)
      layout()
    }
    function setOpen(v:boolean){
      if(open===v)return
      open=v
      rg.classList.toggle('is-paused',v)
      for(const t of live()){
        if(v){clearTimeout(t.timer);t.left=Math.max(500,t.left-(Date.now()-t.since))}
        else timer(t)
      }
      layout()
    }
    rg.addEventListener('pointerenter',()=>{clearTimeout(leave);setOpen(true)},options)
    rg.addEventListener('pointerleave',()=>{
      clearTimeout(leave)
      leave=window.setTimeout(()=>{if(!rg.contains(document.activeElement))setOpen(false)},120)
    },options)
    rg.addEventListener('focusin',()=>setOpen(true),options)
    rg.addEventListener('focusout',e=>{if(!rg.contains(e.relatedTarget as Node|null))setOpen(false)},options)
    rg.addEventListener('keydown',e=>{
      if(e.key!=='Escape')return
      const t=live().find(x=>x.el.contains(e.target as Node))
      if(t){e.preventDefault();e.stopPropagation();dismiss(t)}
    },options)
    return ()=>{
      listeners.abort()
      resize.disconnect()
      clearTimeout(leave)
      for(const t of items){clearTimeout(t.timer);t.animation?.cancel();t.el.remove()}
      clearSuccess.current=()=>{}
      push.current=()=>{}
    }
  },[ready])
  const region=<div className="ux u435 study-feedback"><section className="u435-rg" ref={ref} aria-label="操作提示"/></div>
  return {notify,region}
}
