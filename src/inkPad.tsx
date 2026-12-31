import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import { Plus } from 'lucide-react'
import { id, inkSchema, type Ink } from './model'
import { drawSegment, eraserRadius, lineHeight, maxHeight, paint, paperWidth, touches, type Stroke } from './ink'
import type { InkTools } from './inkTools'

type Props = {
  label:string; draftKey:string; value?:Ink; tools:InkTools; compact:boolean; deadline?:string; scratch?:boolean
  onSave:(sheet:Ink,stamp:number)=>Promise<void>; onBusy:(n:number)=>void
}
type Gesture = {
  id:number; rect:DOMRect; before:Ink; stroke?:Stroke; last?:number[]; scrollY?:number; changed:boolean; stamp:number
}

export function InkPad(props:Props) {
  const {label,tools,draftKey,value,compact}=props
  const latest=useRef(props)
  latest.current=props
  const cacheKey='studyloop-unsaved-ink:'+draftKey
  const initial=useRef<Ink>({height:compact ? (window.innerWidth<600 ? 360 : 225) : 540, strokes:[]})
  const doc=useRef(value ?? initial.current)
  const [height,setHeight]=useState(doc.current.height)
  const [empty,setEmpty]=useState(!doc.current.strokes.length)
  const canvas=useRef<HTMLCanvasElement>(null)
  const eraserPointer=useRef<HTMLSpanElement>(null)
  const penPointer=useRef<HTMLSpanElement>(null)
  const visible=useRef(false)
  const gesture=useRef<Gesture|null>(null)
  const undo=useRef<Ink[]>([]), redo=useRef<Ink[]>([])
  const save=useRef({dirty:false,first:0,time:0,version:0,timer:0,saving:0,mounted:false})
  const history=()=>{
    latest.current.tools.focus({key:draftKey,canUndo:undo.current.length>0,canRedo:redo.current.length>0,
      undo:()=>step(undo.current,redo.current),redo:()=>step(redo.current,undo.current)})
  }
  function redraw() {
    const el=canvas.current
    if(!el || !visible.current) return
    const scale=Math.min(2,Math.max(1,Math.ceil(el.clientWidth*window.devicePixelRatio/paperWidth)))
    const w=paperWidth*scale,h=doc.current.height*scale
    if(el.width!==w || el.height!==h){el.width=w;el.height=h}
    const ctx=el.getContext('2d')
    if (!ctx) return
    ctx.setTransform(scale,0,0,scale,0,0)
    ctx.clearRect(0,0,paperWidth,doc.current.height)
    paint(ctx,doc.current.strokes)
    if(gesture.current?.stroke) paint(ctx,[gesture.current.stroke])
  }
  function sync() {
    setHeight(doc.current.height)
    setEmpty(!doc.current.strokes.length)
    redraw()
  }
  function buffer(){
    const d=save.current
    if(!d.dirty && !d.saving) return
    try { sessionStorage.setItem(cacheKey,JSON.stringify({sheet:doc.current,stamp:d.time})) } catch { /* optional crash recovery */ }
  }
  function flush(){
    clearTimeout(save.current.timer)
    const d=save.current
    if(!d.dirty)return
    const version=d.version
    const sheet=doc.current
    d.saving++;d.dirty=false
    latest.current.onBusy(-1)
    void latest.current.onSave(sheet,d.time).then(()=>{
      if(d.version===version) {
        try {sessionStorage.removeItem(cacheKey)} catch { /* optional */ }
      }
    }).catch(()=>{
      if (version===d.version && !d.dirty) {
        d.dirty=true
        if(d.mounted) latest.current.onBusy(1)
        buffer()
      }
    }).finally(()=>{d.saving--})
  }
  function queue(stamp:number){
    const d=save.current
    if(!latest.current.scratch)doc.current={...doc.current,imageId:doc.current.strokes.length ? 'ink-'+id() : undefined}
    if(!d.dirty){d.first=stamp;d.dirty=true;latest.current.onBusy(1)}
    d.time=stamp;d.version++
    clearTimeout(d.timer)
    d.timer=window.setTimeout(flush,Math.max(0,Math.min(230,1350-(stamp-d.first))))
  }
  function record(next:Ink,previous:Ink,stamp=Date.now(),painted=false){
    undo.current.push(previous)
    if(undo.current.length>80)undo.current.shift()
    redo.current=[]
    doc.current=next
    if(painted) setEmpty(false)
    else sync()
    history();queue(stamp)
  }
  function step(from:Ink[],to:Ink[]){
    if(gesture.current || !from.length || expired(Date.now()))return
    to.push(doc.current);doc.current=from.pop()!
    sync();history();queue(Date.now())
  }
  function expired(time:number) {
    const deadline=latest.current.deadline
    return !!deadline && time>=Date.parse(deadline)
  }
  function finish(){
    const g=gesture.current
    gesture.current=null
    if(!g || !g.changed)return
    const sheet=doc.current
    if(g.stroke) {
      const p=g.stroke.points
      const height=p[p.length-2]>sheet.height-30 ? Math.min(maxHeight,sheet.height+lineHeight*3) : sheet.height
      // Commit only the last half-segment. Redrawing a whole page on every
      // pen-up makes long proofs progressively slower to write.
      const ctx=canvas.current?.getContext('2d')
      if(ctx)drawSegment(ctx,g.stroke,p.length-3,true)
      record({height,strokes:[...sheet.strokes,g.stroke]},g.before,g.stamp,!!ctx && height===sheet.height)
    } else record(sheet,g.before,g.stamp)
  }
  function sample(e:PointerEvent,g:Gesture) {
    const t=Date.now()
    if(expired(t))return
    g.stamp=t
    const sc=paperWidth/g.rect.width
    const x=Math.max(0,Math.min(paperWidth,Math.round((e.clientX-g.rect.left)*sc*10)/10))
    const y=Math.max(0,Math.min(doc.current.height,Math.round((e.clientY-g.rect.top)*sc*10)/10))
    const last=g.last
    const d=last ? Math.hypot(x-last[0],y-last[1]) : 0
    if(last && d<0.65)return
    g.last=[x,y]
    if(g.stroke) {
      const s=g.stroke, p=s.points
      const pressure=e.pointerType==='pen' && e.pressure>0 ? Math.round(e.pressure*100)/100 : 0.5
      p.push(x,y,pressure)
      const ctx=canvas.current?.getContext('2d')
      if(ctx) drawSegment(ctx,s,Math.max(0,p.length-6),p.length===3)
      g.changed=true
    } else {
      const r=eraserRadius(sc)
      const keep=doc.current.strokes.filter(s=>{
        if(touches(s,x,y,r))return false
        if(last && d>r) for(let k=r;k<d;k+=r) {
          if(touches(s,x+(last[0]-x)*k/d,y+(last[1]-y)*k/d,r))return false
        }
        return true
      })
      if(keep.length!==doc.current.strokes.length){
        doc.current={height:doc.current.height,strokes:keep}
        g.changed=true;redraw()
      }
    }
  }
  function hidePointers() {
    if(eraserPointer.current)eraserPointer.current.hidden=true
    if(penPointer.current)penPointer.current.hidden=true
  }
  function showPointer(e:ReactPointer<HTMLCanvasElement>) {
    const rect=e.currentTarget.getBoundingClientRect()
    const x=e.clientX-rect.left,y=e.clientY-rect.top
    const {pen,finger}=latest.current.tools
    const g=gesture.current
    if(pen.tool==='hand' || !rect.width || x<0 || y<0 || x>rect.width || y>rect.height ||
      (e.pointerType==='touch' && (!finger || !e.isPrimary || !e.buttons))) {
      hidePointers();return
    }
    const erasing=pen.tool==='eraser' || !!(e.buttons & 34) || (g?.id===e.pointerId && !g.stroke && g.scrollY===undefined)
    const marker=erasing ? eraserPointer.current : penPointer.current
    const other=erasing ? penPointer.current : eraserPointer.current
    if(other)other.hidden=true
    if(!marker)return
    if(erasing) {
      const scale=paperWidth/rect.width
      const size=2*eraserRadius(scale)/scale
      marker.style.width=marker.style.height=size+'px'
    }
    marker.style.left=x+'px'
    marker.style.top=y+'px'
    marker.hidden=false
  }
  function down(e:ReactPointer<HTMLCanvasElement>) {
    if(gesture.current || expired(Date.now()) || ![0,2,5].includes(e.button))return
    const {finger,pen}=latest.current.tools
    if(e.pointerType==='touch' && (!finger || !e.isPrimary || pen.tool==='hand'))return
    e.preventDefault()
    const el=e.currentTarget
    el.focus({preventScroll:true})
    el.setPointerCapture(e.pointerId)
    if(!visible.current){visible.current=true;redraw()}
    const g:Gesture={id:e.pointerId,rect:el.getBoundingClientRect(),before:doc.current,changed:false,stamp:Date.now()}
    gesture.current=g
    if(pen.tool==='hand'){g.scrollY=e.clientY;return}
    if(pen.tool==='pen' && e.button===0 && !(e.buttons&32))g.stroke={color:pen.color,size:pen.size,points:[]}
    showPointer(e);history();sample(e.nativeEvent,g)
  }
  function move(e:ReactPointer<HTMLCanvasElement>){
    showPointer(e)
    const g=gesture.current
    if(!g || e.pointerId!==g.id)return
    if(g.scrollY!==undefined) {
      e.currentTarget.closest('.pane-scroll')?.scrollBy(0,g.scrollY-e.clientY)
      g.scrollY=e.clientY
      return
    }
    const samples=e.nativeEvent.getCoalescedEvents?.()
    if(samples?.length)for(const event of samples)sample(event,g)
    else sample(e.nativeEvent,g)
  }
  function up(e:ReactPointer<HTMLCanvasElement>){
    const g=gesture.current
    if(g?.id===e.pointerId) {
      if(e.type==='pointerup' && g.scrollY===undefined)sample(e.nativeEvent,g)
      finish()
    }
    if(e.pointerType==='touch' || e.type==='pointercancel')hidePointers()
    else showPointer(e)
  }

  useLayoutEffect(()=>{
    const el=canvas.current!
    const d=save.current
    d.mounted=true
    const observer=new IntersectionObserver(([entry])=>{
      visible.current=entry.isIntersecting || !!gesture.current
      if(visible.current) redraw()
      else {el.width=1;el.height=1}
    },{rootMargin:'360px'})
    observer.observe(el)
    try {
      const cached=sessionStorage.getItem(cacheKey)
      if(cached) {
        const {sheet,stamp}=JSON.parse(cached)
        if(Number.isFinite(stamp) && !expired(stamp)){
          doc.current=inkSchema.parse(sheet);sync();queue(stamp)
        }
      }
    } catch { /* use the saved copy if recovery data is invalid */ }
    const leave=()=>{finish();buffer();flush()}
    const hide=()=>{if(document.hidden)leave()}
    window.addEventListener('pagehide',leave)
    window.addEventListener('studyloop-flush',leave)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      observer.disconnect()
      d.mounted=false
      window.removeEventListener('pagehide',leave)
      window.removeEventListener('studyloop-flush',leave)
      document.removeEventListener('visibilitychange',hide)
      leave()
      latest.current.tools.blur(draftKey)
    }
  },[draftKey])
  useEffect(()=>{
    // A clear, or a change from a second tab. Never repaint over an in-flight edit.
    const d=save.current
    if(d.dirty || d.saving || gesture.current || doc.current===value)return
    const next=value ?? initial.current
    if(next.height===doc.current.height && next.strokes.length===doc.current.strokes.length && next.imageId===doc.current.imageId)return
    doc.current=next
    undo.current=[];redo.current=[]
    latest.current.tools.blur(draftKey)
    sync()
  },[value?.imageId,value?.height])
  useLayoutEffect(()=>{hidePointers()},[tools.pen.tool,tools.finger])
  // Set this before contact. Pointer-down is too late to prevent native panning.
  const touchAction=tools.finger && tools.pen.tool!=='hand' ? 'none' : 'pan-y pinch-zoom'
  return <div className="ink-pad">
    <div className={'ink-paper ink-'+tools.pen.paper} style={{aspectRatio:paperWidth+'/'+height,backgroundSize:tools.pen.paper==='rule'?'100% '+(lineHeight*100/height)+'%':(lineHeight*50/paperWidth)+'% '+(lineHeight*50/height)+'%'}}>
      <canvas ref={canvas} width="1" height="1" className={'ink-canvas '+tools.pen.tool} tabIndex={0}
        aria-label={label+'手写区'} onPointerDown={down} onPointerMove={move} onPointerUp={up} onLostPointerCapture={up}
        onPointerCancel={up} onContextMenu={e=>e.preventDefault()} onFocus={history}
        style={{touchAction}}
        onPointerEnter={e=>{e.currentTarget.style.touchAction=e.pointerType==='pen'?'none':touchAction;showPointer(e)}}
        onPointerLeave={e=>{e.currentTarget.style.touchAction=touchAction;hidePointers()}}/>
      <span ref={penPointer} className="ink-pen-pointer" hidden aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M3 21L5 14L16.5 2.5Q17.5 1.5 19 3L21 5Q22.5 6.5 21.5 7.5L10 19Z" fill="#181818" stroke="white" strokeWidth="2.2" strokeLinejoin="round"/>
          <path d="M3 21L5 14L16.5 2.5Q17.5 1.5 19 3L21 5Q22.5 6.5 21.5 7.5L10 19Z" stroke="#181818" strokeWidth="1" strokeLinejoin="round"/>
          <path d="M5 14L10 19M14 5L19 10" stroke="white" strokeWidth="1.3" strokeLinecap="round"/>
        </svg>
      </span>
      <span ref={eraserPointer} className="ink-eraser-pointer" hidden aria-hidden="true">
        <svg className="ink-eraser-glyph" width="18" height="18" viewBox="0 0 24 24" fill="none">
          <path d="M5 16L13.5 3.5Q15 2 16.5 3.5L22 9Q23 10 22 11.5L13 21H9Z" fill="#e5e5e5" stroke="white" strokeWidth="3" strokeLinejoin="round"/>
          <path d="M5 16L13.5 3.5Q15 2 16.5 3.5L22 9Q23 10 22 11.5L13 21H9Z" stroke="#252525" strokeWidth="1.6" strokeLinejoin="round"/>
          <path d="M9.5 10L17.5 17" stroke="#252525" strokeWidth="1.6"/>
        </svg>
      </span>
      {empty && <span className="ink-placeholder">{props.scratch?'在这里演算':'在这里落笔'}</span>}
    </div>
    {props.scratch && <button type="button" className="scratch-clear" title="清空本题草稿，可撤销" disabled={empty}
      onClick={()=>{if(!expired(Date.now()))record({height:doc.current.height,strokes:[]},doc.current)}}>清空草稿</button>}
    <button type="button" className="ink-grow" aria-label={label+'加纸'} title="在本题下方增加三行"
      disabled={height>=maxHeight} onClick={()=>{if(!expired(Date.now()))record({...doc.current,height:Math.min(maxHeight,doc.current.height+lineHeight*3)},doc.current)}}>
      <Plus size={14}/>{height>=maxHeight?'已到纸张末尾':'加纸'}
    </button>
  </div>
}
