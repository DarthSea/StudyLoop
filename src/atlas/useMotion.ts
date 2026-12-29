import {useLayoutEffect,useRef,type RefObject} from 'react'
import {trace,type Edge,type Route} from './paths'
import type {Branch} from './catalog'
import type {Camera,Frame} from './layout'

type Position=Frame&{alpha:number}
export type Stroke=Edge&{route:Route}
const clamp=(x:number)=>Math.max(0,Math.min(1,x))
function ease(time:number){
  const t=clamp(time)
  // A quiet start, with a longer deceleration than acceleration.
  return t*t*(3-2*t)+1.6*t*t*(1-t)*(1-t)
}
const blend=(a:number,b:number,t:number)=>a+(b-a)*t

// A selection only changes paint. The animation depends on the displayed branch and
// slots, never on which lesson is being read, which button is hovered, or the camera.
export function useMotion(plane:RefObject<HTMLDivElement|null>,nodes:Branch[],frames:Frame[],strokes:Stroke[],
  camera:Camera,scale:number,ready:boolean){
  const positions=useRef(new Map<string,Position>())
  const previous=useRef({scale:1,x:0,y:0})
  useLayoutEffect(()=>{
    if(!ready)return
    const surface=plane.current!
    const buttons=surface.querySelectorAll<HTMLElement>('.at-node')
    const connectors=Array.from(surface.querySelectorAll<SVGGElement>('.at-stroke'),g=>({
      g,path:g.querySelector('path.at-edge')!,start:g.querySelector('.at-port-a'),
      end:g.querySelector('.at-port-b'),label:g.querySelector('.at-line-note'),
    }))
    const old=previous.current
    const prev=new Map(Array.from(positions.current,([path,p])=>[path,{
      ...p,x:(p.x*old.scale+old.x-camera.x)/scale,y:(p.y*old.scale+old.y-camera.y)/scale,
      w:p.w*old.scale/scale,h:p.h*old.scale/scale,
    }]))
    const source=prev.get(nodes[0].path)??{x:0,y:0}
    const unchanged=prev.size===nodes.length&&nodes.every((n,i)=>{
      const p=prev.get(n.path),f=frames[i]
      return p&&p.alpha===1&&Math.hypot(f.x-p.x,f.y-p.y,f.w-p.w,f.h-p.h)<.01
    })
    const initial=nodes.map((node,i)=>{
      const prior=prev.get(node.path),to=frames[i]
      const start=prior??{x:source.x+(.14*to.x),y:source.y+(.14*to.y),w:to.w*.88,h:to.h*.88,alpha:0}
      const delay=prior||!i?0:48+(i-1)*26
      return {start,to,delay,duration:prior?738:i?748:720}
    })
    const query=matchMedia('(prefers-reduced-motion: reduce)')
    const time=performance.now()
    const finish=Math.max(...initial.map(s=>s.delay+s.duration))
    let frame=0
    surface.dataset.layout='moving'
    const tick=(now:number)=>{
      const elapsed=unchanged||query.matches?finish:Math.max(0,now-time)
      const coords=initial.map(({start,to,delay,duration},i)=>{
        const t=ease((elapsed-delay)/duration)
        const x=blend(start.x,to.x,t),y=blend(start.y,to.y,t)
        const w=blend(start.w,to.w,t),h=blend(start.h,to.h,t)
        const alpha=blend(start.alpha,1,ease((elapsed-delay-(i?124:0))/(i?488:410)))
        buttons[i].style.transform='translate(-50%,-50%) translate('+x+'px,'+y+'px) scale('+w/to.w+','+h/to.h+')'
        buttons[i].style.opacity=String(alpha)
        return {x,y,w,h,alpha}
      })
      positions.current=new Map(nodes.map((n,i)=>[n.path,coords[i]]))
      strokes.forEach(({a,b,route},i)=>{
        const {g,path,start,end,label}=connectors[i]
        const from=coords[a],to=coords[b]
        const stroke=trace(from,to,route)
        const alpha=Math.min(from.alpha,to.alpha)
        if(!stroke||alpha<.01){g.style.opacity='0';return}
        path.setAttribute('d',stroke.d)
        start?.setAttribute('cx',String(stroke.start.x))
        start?.setAttribute('cy',String(stroke.start.y))
        end?.setAttribute('cx',String(stroke.end.x))
        end?.setAttribute('cy',String(stroke.end.y))
        if(label)label.setAttribute('transform','translate('+stroke.mid.x+' '+stroke.mid.y+')')
        g.style.opacity=String(ease((alpha-.14)/.86))
      })
      if(elapsed<finish)frame=requestAnimationFrame(tick)
      else surface.dataset.layout='settled'
    }
    const stop=()=>{if(query.matches){cancelAnimationFrame(frame);tick(time+finish)}}
    query.addEventListener('change',stop)
    tick(time)
    return ()=>{cancelAnimationFrame(frame);query.removeEventListener('change',stop)}
  },[plane,nodes,frames,strokes,ready])
  useLayoutEffect(()=>{previous.current={x:camera.x,y:camera.y,scale}},[camera,scale])
}
