import {useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent} from 'react'
import {ArrowUpLeft,ChevronLeft,ChevronRight,Focus,Link2,Minus,Plus,Scan} from 'lucide-react'
import {childLabel,levels,type Branch} from './catalog'
import {arrange,fit,limit,origin,type Camera} from './layout'
import {connect,routeFor,type Kind,type Edge} from './paths'
import {readPosition,remember} from './client'
import {Insignia,Rosette} from './Insignia'
import {useMotion} from './useMotion'

const kindLabel={directory:'目录',prerequisite:'前置 → 后续',related:'关联'}
function Legend({kinds}:{kinds:Kind[]}){
  return <div className="at-legend" aria-label="关系图例">
    {kinds.map(k=><span key={k} data-kind={k}>
      <svg viewBox="0 0 29 12" fill="none" aria-hidden="true">
        <path d="M2 6H26" stroke="var(--edge)" strokeDasharray={k==='related'?'4 4':undefined} strokeWidth="1.8"/>
        {k==='prerequisite'?<path d="M19 1 29 6 19 11 21 6Z" fill="var(--edge)"/>:
          k==='directory'&&<circle cx="25" cy="6" r="3" stroke="var(--edge)" strokeWidth="1.4" fill="var(--surface)"/>}
      </svg>{kindLabel[k]}
    </span>)}
    {!kinds.length&&<span>当前节点</span>}
  </div>
}

const zero={x:0,y:0}
function restore(path:string):Camera{
  try{
    const p=JSON.parse(readPosition('camera/'+path))
    if([p.x,p.y,p.zoom,p.batch].every(Number.isFinite)&&p.zoom>=.56&&p.zoom<=2&&p.batch>=0&&Number.isInteger(p.batch))return p
  }catch{ /* first visit */ }
  return origin
}


export default function Graph({focus,selected,visit,up}:{focus:Branch,selected?:Branch,visit:(node:Branch)=>void,up:()=>void}){
  const marker=useId()
  const board=useRef<HTMLDivElement>(null),plane=useRef<HTMLDivElement>(null)
  const [size,setSize]=useState({width:0,height:0})
  const [spot,setSpot]=useState(()=>({path:focus.path,camera:restore(focus.path)}))
  const camera=useMemo(()=>spot.path===focus.path?spot.camera:restore(focus.path),[spot,focus.path])

  const [hover,setHover]=useState<number>()
  const [show,setShow]=useState(true)
  const [expanded,enlarge]=useState(false)
  const drag=useRef<{x:number,y:number,id:number,from:Camera}|null>(null)
  const lastSelection=useRef('')
  const {width,height}=size
  const max=limit(width,height)
  useLayoutEffect(()=>{
    const el=board.current!
    const resize=()=>setSize(s=>s.width===el.clientWidth&&s.height===el.clientHeight?s:{width:el.clientWidth,height:el.clientHeight})
    resize()
    const observer=new ResizeObserver(resize)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{
    setHover(undefined);drag.current=null
    return ()=>{drag.current=null}
  },[focus.path])

  const batches=Math.ceil(focus.children.length/max)
  const reveal=(selected?.path??'')+'@'+max
  // Direct links and search can open a different batch. Selecting an already visible
  // item must never change a slot, reset pan or zoom, or replace the section anchor.
  const batch=selected&&lastSelection.current!==reveal?
    Math.floor(selected.index/max):Math.min(camera.batch,Math.max(0,batches-1))
  const nodes=useMemo(()=>[focus,...focus.children.slice(batch*max,(batch+1)*max)],[focus,batch,max])
  const frames=useMemo(()=>arrange(width,height,nodes.length-1),[width,height,nodes.length])
  const fitted=fit(frames,width,height)
  const scale=fitted*camera.zoom
  const edges=useMemo(()=>{
    const all=connect(nodes)
    const room={x:width/(2*fitted)-12,y:height/(2*fitted)-12}
    return all.map(edge=>{
      const parallel=edge.a>0&&all.some(e=>e!==edge&&e.a===edge.b&&e.b===edge.a)
      return {...edge,route:routeFor(frames,edge,parallel,room)}
    })
  },[nodes,frames,fitted,width,height])
  const inView=(next:Camera):Camera=>{
    const bound=(length:number,d:number)=>Math.max(-length*.75,Math.min(length*.75,d))
    return {...next,x:bound(width,next.x),y:bound(height,next.y)}
  }
  function move(next:Camera){
    const safe=inView(next)
    setSpot({path:focus.path,camera:safe})
    remember('camera/'+focus.path,JSON.stringify(safe))
  }
  function zoomTo(factor:number,anchor=zero){
    const zoom=Math.min(2,Math.max(.56,camera.zoom*factor))
    const offset=(key:'x'|'y')=>anchor[key]-(anchor[key]-camera[key])*zoom/camera.zoom
    move({...camera,zoom,x:offset('x'),y:offset('y')})
  }
  const zoomRef=useRef(zoomTo)
  useLayoutEffect(()=>{zoomRef.current=zoomTo})
  useEffect(()=>{
    const el=board.current!
    function wheel(e:WheelEvent){
      if(e.ctrlKey||e.metaKey||!e.deltaY||width<500)return
      e.preventDefault()
      const rect=el.getBoundingClientRect()
      zoomRef.current(Math.exp(Math.max(-.17,Math.min(.17,-e.deltaY*.0016))),
        {x:e.clientX-rect.left-rect.width/2,y:e.clientY-rect.top-rect.height/2})
    }
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  },[width])

  useLayoutEffect(()=>{
    if(!width||!height)return
    lastSelection.current=reveal
    if(camera.batch!==batch)move({...camera,batch})
  },[reveal,batch,width,height,camera])
  useMotion(plane,nodes,frames,edges,camera,scale,!!(width&&height))
  useEffect(()=>{
    if(!expanded)return
    const escape=(e:globalThis.KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();enlarge(false)}}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[expanded])
  function key(e:KeyboardEvent){
    if(e.ctrlKey||e.altKey||e.metaKey||e.nativeEvent.isComposing)return
    const by=e.shiftKey?90:32
    switch(e.key){
      case '+':case '=':zoomTo(1.15);break
      case '-':zoomTo(1/1.15);break
      case '0':move({...origin,batch});break
      case 'ArrowLeft':move({...camera,x:camera.x+by});break
      case 'ArrowRight':move({...camera,x:camera.x-by});break
      case 'ArrowUp':move({...camera,y:camera.y+by});break
      case 'ArrowDown':move({...camera,y:camera.y-by});break
      case 'Escape':setHover(undefined);break
      default:return
    }
    e.preventDefault()
  }
  const chosen=selected?nodes.indexOf(selected):-1
  const active=chosen>0?chosen:hover
  const near=new Set<number>([0,active??0])
  const visible=(e:Edge)=>!e.a||show
  const strong=(e:Edge)=>active!==undefined&&(e.a===active||e.b===active)
  const kindFor=(i:number)=>edges.find(e=>!!e.a&&visible(e)&&strong(e)&&(e.a===i||e.b===i))
  edges.forEach(e=>{if(visible(e)&&strong(e)){near.add(e.a);near.add(e.b)}})
  const hasLinks=edges.some(e=>e.a!==0)
  const legend=(Object.keys(kindLabel) as Kind[]).filter(kind=>edges.some(e=>e.kind===kind&&visible(e)))
  const browse=(node:Branch)=>{if(!node.summary)enlarge(false);visit(node)}
  const miniScale=Math.min(108/Math.max(width,1),64/Math.max(height,1))*fitted
  const home=()=>selected?visit(focus):move({...origin,batch})
  return <section className={'at-graph'+(expanded?' at-expanded':'')} aria-label="知识网络">
    <header className="at-graph-head">
      <Legend kinds={legend}/>
      <div className="at-graph-actions">
        {expanded&&selected&&<button className="at-btn" onClick={()=>enlarge(false)}>查看讲解</button>}
        {hasLinks&&<button className="at-btn at-link-toggle" title={show?'隐藏知识点之间的关系':'显示知识点之间的关系'}
          aria-pressed={show} aria-label="关系线" onClick={()=>setShow(!show)}><Link2 size={16}/><span>关系线</span></button>}
        {focus.parent&&<button className="at-btn" onClick={()=>{if(!selected)enlarge(false);up()}}><ArrowUpLeft size={16}/>{selected?'返回小节目录':'上一级'}</button>}
        <button className="at-icon" title={expanded?'退出大图':'放大画布'} aria-label={expanded?'退出大图':'放大画布'}
          aria-pressed={expanded} onClick={()=>enlarge(!expanded)}><Scan size={18}/></button>
      </div>
    </header>
    <div ref={board} className="at-board" tabIndex={0} role="group" aria-label="图谱画布，方向键平移，加减键缩放，0 键复位" onKeyDown={key}
      onPointerDown={e=>{
        if(!e.isPrimary||e.button!==0||(e.target as Element).closest('button'))return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current={x:e.clientX,y:e.clientY,from:camera,id:e.pointerId}
      }}
      onPointerMove={e=>{
        const d=drag.current
        if(d&&d.id===e.pointerId)move({...d.from,x:d.from.x+e.clientX-d.x,y:d.from.y+e.clientY-d.y})
      }}
      onLostPointerCapture={()=>{drag.current=null}}>
      <div ref={plane} className="at-plane" style={{transform:'translate('+camera.x+'px,'+camera.y+'px) scale('+scale+')'}}>
        <svg className="at-lines" width="1" height="1" overflow="visible" aria-hidden="true">

          <defs>
            <marker id={marker} markerUnits="userSpaceOnUse" markerWidth="14" markerHeight="14" viewBox="0 0 14 14"
              refX="13" refY="7" orient="auto">
              <path d="M1 1.7Q.5 1 2 1.25L13 6.6Q13.8 7 13 7.4L2 12.75Q.5 13 1 12.3L4 7Z" fill="var(--at-arrow)"/>
            </marker>
          </defs>
          {edges.map((edge,i)=>{
            const {a,b,kind,inferred,reason}=edge
            const highlight=strong(edge),dim=active!==undefined&&!highlight
            return <g key={i} className={'at-stroke'+(highlight?' strong':'')+(dim?' faint':'')} data-kind={kind}
              data-inferred={!!inferred} style={{display:visible(edge)?undefined:'none'}}>
              <title>{nodes[a].title}{kind==='prerequisite'?' → ':' — '}{nodes[b].title}{inferred?' · 推断':''}{reason?' · '+reason:''}</title>
              <path className={'at-edge'+(highlight?' strong':'')} data-kind={kind} data-from={nodes[a].id} data-to={nodes[b].id}
                markerEnd={kind==='prerequisite'?'url(#'+marker+')':undefined}/>
              <circle className="at-port-a" r={a?3:2.3}/>
              {kind!=='prerequisite'&&<circle className="at-port-b" r={a?3:2.8}/>}
              {inferred&&<g className="at-line-note">
                <rect x="-20" y="-10" width="40" height="20" rx="10"/>
                <text textAnchor="middle" y="4">推断</text>
              </g>}
            </g>
          })}
        </svg>
        {nodes.map((node,i)=>{
          const central=i===0,chosenHere=i===chosen
          const label=node.depth===3&&node.pending?'待核实':levels[node.depth]
          const current=chosen>0?chosenHere:central
          const relation=i&&!chosenHere&&i!==active?kindFor(i):undefined
          const role=relation&&(relation.kind==='related'?'关联':relation.a===i?'前置':'后续')
          const annotation=role?role+(relation?.inferred?' · 推断':''):chosenHere?'正在阅读':label
          const description=label+' · '+node.title
          const style={width:frames[i].w,height:frames[i].h}
          return <button key={node.path} className={'at-node'+(central?' central':'')+(active!==undefined&&!near.has(i)?' faint':'')}
            data-depth={node.depth} data-id={node.id} data-tint={node.index%6} data-active={chosenHere}
            data-linked={role} style={style} aria-label={central?'当前'+description:description}
            aria-current={current?'location':undefined} aria-pressed={node.summary?chosenHere:undefined}
            aria-description={relation?annotation+' · '+relation.reason:undefined}
            title={description+(relation?' · '+annotation+' · '+relation.reason:'')}
            onMouseEnter={()=>setHover(i)} onMouseLeave={()=>setHover(undefined)}
            onFocus={e=>{
              setHover(i)
              if(!e.currentTarget.matches(':focus-visible'))return
              const f=frames[i]
              // Nudge an offscreen keyboard target just inside the edge without centering it.
              const nudge=(p:number,extent:number,bound:number)=>{
                const room=Math.max(0,(bound-extent*scale)/2-6)
                return Math.max(-room,Math.min(room,p))-p
              }
              const dx=nudge(f.x*scale+camera.x,f.w,width),dy=nudge(f.y*scale+camera.y,f.h,height)
              if(dx||dy)move({...camera,x:camera.x+dx,y:camera.y+dy})
            }} onBlur={()=>setHover(undefined)}
            onClick={()=>central?home():browse(node)}>
            {central&&<Rosette/>}
            <span className="at-symbol"><Insignia title={node.title} index={node.index}
              subject={node.depth===0?{id:node.id,name:node.title}:undefined}/></span>
            <span className="at-caption">
              <span className="at-node-type">{central?childLabel(focus):node.depth<3?childLabel(node):
                <><span>{String(node.index+1).padStart(2,'0')}</span><i/>{annotation}</>}</span>
              <strong>{node.title}</strong>
            </span>
          </button>
        })}
      </div>
    </div>
    <div className="at-control-area">
      <div className="at-mini" role="group" aria-label="局部缩略图">
        <svg width={128} height={76} viewBox="-64 -38 128 76" aria-hidden="true">
          {edges.map(({a,b},i)=>visible(edges[i])&&<line key={i} data-kind={edges[i].kind} className={strong(edges[i])?'strong':undefined} x1={frames[a].x*miniScale} y1={frames[a].y*miniScale}
            x2={frames[b].x*miniScale} y2={frames[b].y*miniScale}/>)}
          {camera!==origin&&<rect x={(-camera.x-width/2)*miniScale/scale} y={(-camera.y-height/2)*miniScale/scale}
            width={width*miniScale/scale} height={height*miniScale/scale} rx="4"/>}
        </svg>
        {nodes.map((node,i)=><button key={node.path} data-depth={node.depth} data-tint={node.index%6} data-active={chosen===i} aria-label={'缩略图 · '+node.title}
          title={i?node.title:selected?'返回小节目录':'复位视图'} style={{left:64+frames[i].x*miniScale,top:38+frames[i].y*miniScale}}
          onClick={()=>i?browse(node):home()}/>)}
      </div>
      {batches>1&&<div className="at-zoom at-batch">
        <button disabled={!batch} aria-label="上一组" onClick={()=>move({...origin,batch:batch-1})}><ChevronLeft size={17}/></button>
        <span aria-live="polite">{batch+1} / {batches}</span>
        <button disabled={batch+1>=batches} aria-label="下一组" onClick={()=>move({...origin,batch:batch+1})}><ChevronRight size={17}/></button>
      </div>}
      <div className="at-zoom">
        <button title="缩小" aria-label="缩小" disabled={camera.zoom<=.56} onClick={()=>zoomTo(1/1.15)}><Minus size={16}/></button>
        <button title="复位视图" aria-label="复位视图" onClick={()=>move({...origin,batch})}>{Math.round(camera.zoom*100)}%</button>
        <button title="放大" aria-label="放大" disabled={camera.zoom>=2} onClick={()=>zoomTo(1.15)}><Plus size={16}/></button>
        <button title="居中" aria-label="居中" onClick={()=>move({...camera,x:0,y:0})}><Focus size={17}/></button>
      </div>
    </div>
    <div className="at-hint">{hover!==undefined&&nodes[hover]?
      <span>{nodes[hover].title}{hover!==active&&kindFor(hover)?.reason?'　'+kindFor(hover)?.reason:''}</span>:
      <span>{selected&&legend.includes('prerequisite')?'按箭头方向，先学前置，再读后续':focus.depth===2?'选择知识点阅读 · 拖动平移 · 滚轮缩放':'拖动平移 · 滚轮缩放 · 选择节点展开'}</span>}</div>
  </section>
}
