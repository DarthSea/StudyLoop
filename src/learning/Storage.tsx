// <!-- Lucian UX/UI Prompt #472 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#472 -->
import {useEffect,useState,useRef,type CSSProperties} from 'react'
import {bytes,quota,totalBytes,categories,type Material} from './material'
import './lucian-472.css'
const ids=['p','a','d','o','f']
export function Storage({files}:{files:Material[]}){
  const host=useRef<HTMLDivElement>(null),legend=useRef<HTMLUListElement>(null)
  const [on,select]=useState(-1),[visible,play]=useState(false),[fraction,advance]=useState(1)
  const total=totalBytes(files)
  useEffect(()=>{
    const root=host.current!
    let frame=0
    const start=()=>{
      play(true)
      if(matchMedia('(prefers-reduced-motion:reduce)').matches){advance(1);return}
      advance(0)
      const begin=performance.now()+120
      function tick(now:number){
        const k=Math.max(0,Math.min(1,(now-begin)/1250))
        advance(1-Math.pow(1-k,3))
        if(k<1)frame=requestAnimationFrame(tick)
      }
      frame=requestAnimationFrame(tick)
    }
    if(matchMedia('(prefers-reduced-motion:reduce)').matches){start();return}
    const io=new IntersectionObserver(es=>{
      if(es.some(e=>e.isIntersecting)){io.disconnect();start()}
    },{threshold:.4})
    io.observe(root)
    return ()=>{io.disconnect();cancelAnimationFrame(frame)}
  },[])
  const parts=[...categories,'可用'].map((name,i)=>({name,size:i<4?totalBytes(files.filter(m=>m.kind===name)):quota-total,id:ids[i]}))
  const selected=parts[on]
  return <div ref={host} className={'ux u472'+(visible?' is-in':'')+(on>=0?' is-hl':'')}>
    <div className="u472-c"><div className="u472-hd"><h3>原件用量</h3>
      <div className="u472-sw" aria-hidden="true"><p className="u472-us"><b>{bytes(Math.round(total*fraction))}</b> / 128 MB</p>
        <p className={'u472-si'+(selected?' is-tick':'')} data-k={selected?.id} key={on}>
          <i style={{background:'var(--u472-c)'}}/>{selected?.name} <b>{bytes(selected?.size??0)}</b>
          <em>{((selected?.size??0)/quota*100).toFixed(1)}%</em></p>
      </div></div>
      <span className="u472-sr">128 MB 中使用了 {bytes(total)}</span>
      <div className="u472-bar" aria-hidden="true" onPointerLeave={()=>{if(!legend.current?.contains(document.activeElement))select(-1)}}>
        {parts.map((part,i)=><span key={i} className={'u472-s'+(on===i?' is-on':'')} data-k={part.id}
          onPointerEnter={()=>select(i)} style={{'--u472-i':i,'--u472-w':'calc((100% - 8px) * '+part.size/quota+')'} as CSSProperties}/>)}
      </div>
      <ul className="u472-lg" ref={legend}>{parts.map((part,i)=><li key={i} className={i===4?'u472-free':''}>
        <button className={on===i?'is-on':''} data-k={part.id} aria-label={part.name+' '+bytes(part.size)}
          onPointerEnter={()=>select(i)} onPointerLeave={e=>{if(e.currentTarget!==document.activeElement)select(-1)}}
          onClick={()=>select(i)} onFocus={()=>select(i)} onBlur={()=>select(-1)}><i/>{part.name}</button></li>)}</ul>
    </div>
  </div>
}
