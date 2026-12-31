// <!-- Lucian UX/UI Prompt #308 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#308 -->
import {useRef,useLayoutEffect,useState,type RefObject} from 'react'
function rects(root:HTMLElement){
  const rr=root.getBoundingClientRect(),k=root.offsetWidth/(rr.width||1)
  return Array.from(root.querySelectorAll<HTMLElement>('.u308-ph'),ph=>{
    const r=ph.getBoundingClientRect()
    return {ph,x:(r.left-rr.left)*k,y:(r.top-rr.top)*k,w:r.width*k,h:r.height*k}
  })
}

export function useMorph(box:RefObject<HTMLElement|null>){
  const [list,setList]=useState(false)
  const before=useRef<ReturnType<typeof rects>>([])
  const running=useRef<Animation[]>([])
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
      if(i>=12)return // Do not queue long transitions for offscreen collections.
      const a=last[i]
      if(a?.ph!==b.ph||!b.w||!b.h)return
      const sx=a.w/b.w,sy=a.h/b.h
      animations.push(b.ph.animate([{
        transform:'translate('+(a.x-b.x)+'px,'+(a.y-b.y)+'px) scale('+sx+','+sy+')'
      },{transform:'none'}],{duration:160,delay:Math.min(i*6,24),easing:'cubic-bezier(.16,1,.3,1)',fill:'backwards'}))
      const text=b.ph.parentElement!.querySelector('.u308-tx')
      if(list&&text)animations.push(text.animate([{opacity:0,transform:'translateX(-10px)'},{opacity:1,transform:'none'}],{
        duration:160,delay:Math.min(i*6,24),easing:'cubic-bezier(.16,1,.3,1)',fill:'backwards'
      }))
    })
    return ()=>{animations.forEach(a=>a.cancel());animations.length=0}
  },[list])
  return {list,switchView}
}
