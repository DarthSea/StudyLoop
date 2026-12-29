import type {Frame,XY} from './layout'
import type {Branch} from './catalog'

export type Kind='directory'|'prerequisite'|'related'
export type Edge={a:number,b:number,kind:Kind,inferred?:boolean,reason?:string}
export type Trace={d:string,start:XY,end:XY,mid:XY}

// A stored prerequisite points back to a requirement. Its reading direction is the reverse.
export function connect(nodes:Branch[]):Edge[]{
  const edges:Edge[]=nodes.slice(1).map((_,i)=>({a:0,b:i+1,kind:'directory'}))
  if(nodes[0].depth!==2)return edges
  const positions=new Map(nodes.map((n,i)=>[n.id,i]))
  for(const [i,node] of nodes.entries()){
    if(!node.summary?.confirmed)continue
    for(const link of node.summary.links){
      const j=positions.get(link.targetId)
      if(!j||i===j||!nodes[j].summary?.confirmed)continue
      const directed=link.type==='prerequisite'
      const duplicate=!directed&&edges.find(e=>e.kind===link.type&&e.a===j&&e.b===i)
      if(duplicate){
        // One undirected path, with both original statements still available in the reader.
        if(duplicate.inferred&&!link.inferred){duplicate.inferred=false;duplicate.reason=link.source}
        continue
      }
      edges.push({a:directed?j:i,b:directed?i:j,kind:link.type,inferred:link.inferred,reason:link.source})
    }
  }
  return edges
}

const point=(p:XY)=>p.x+' '+p.y
const mix=(a:XY,b:XY,t:number):XY=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t})
function along(a:XY,c:XY,b:XY,t:number){
  return mix(mix(a,c,t),mix(c,b,t),t)
}
function control(a:XY,b:XY,bend:number){
  return {x:(a.x+b.x)/2+(b.y-a.y)*bend,y:(a.y+b.y)/2-(b.x-a.x)*bend}
}
const gap=(p:XY,r:Frame)=>Math.max(Math.abs(p.x-r.x)-r.w/2,Math.abs(p.y-r.y)-r.h/2)

type Side=0|1|2|3
type Rail={from:Side,to:Side,corner:XY[],boundary:number[]}
type Directory={vertical:boolean,side:boolean}
export type Route=number|Rail|Directory
const sides:Side[]=[0,1,2,3]
function port(r:Frame,i:Side,margin=5):XY{
  const x=r.w/2+margin,y=r.h/2+margin
  return {x:r.x+(i===1?x:i===3?-x:0),y:r.y+(i===2?y:i===0?-y:0)}
}
function project(p:XY,i:Side,boundary:number[]){
  return i%2?{x:boundary[i],y:p.y}:{x:p.x,y:boundary[i]}
}
const distance=(a:XY,b:XY)=>Math.hypot(a.x-b.x,a.y-b.y)

// An opposite pair in a packed eight-card ring may have no clear single arc.
// Route through the shortest free outer margin, with a rounded turn at each corner.
function rail(frames:Frame[],a:Frame,b:Frame):Rail{
  const boundary=sides.map(i=>(i===0||i===3?Math.min:Math.max)(...frames.map(f=>{
    const p=port(f,i,20)
    return i%2?p.x:p.y
  })))
  const access=(r:Frame)=>sides.filter(i=>{
    const p=port(r,i)
    return distance(p,project(p,i,boundary))<52
  })
  let length=Infinity
  let route:Rail|undefined
  for(const from of access(a))for(const to of access(b))for(const step of [1,-1]){
    const start=port(a,from),end=port(b,to)
    const corner:XY[]=[]
    let side=from
    while(side!==to){
      const next=(side+step+4)%4 as Side
      corner.push(project(project(start,side,boundary),next,boundary))
      side=next
    }
    const path=[start,project(start,from,boundary),...corner,project(end,to,boundary),end]
    const cost=path.slice(1).reduce((sum,p,i)=>sum+distance(p,path[i]),0)
    if(cost<length){route={from,to,corner,boundary};length=cost}
  }
  // Every satellite in arrange() has at least one side on the convex hull.
  return route!
}
function rounded(a:Frame,b:Frame,{from,to,boundary,corner}:Rail):Trace{
  const start=port(a,from),end=port(b,to)
  const path=[start,project(start,from,boundary),...corner,project(end,to,boundary),end]
  let d='M'+point(start),longest=0,mid=mix(start,end,.5)
  for(let i=1;i<path.length-1;i++){
    const p=path[i],prev=path[i-1],next=path[i+1]
    const u=distance(prev,p),v=distance(p,next)
    if(v>longest){mid=mix(p,next,.5);longest=v}
    const radius=Math.min(22,u*.4,v*.4)
    d+=' L'+point(mix(p,prev,radius/(u||1)))+' Q'+point(p)+' '+point(mix(p,next,radius/(v||1)))
  }
  return {d:d+' L'+point(end),start,end,mid}
}

// Choose a lane once per layout. Prefer the outside arc. Longer chords need clearance
// from the chapter in the middle and from any intervening sibling cards.
export function routeFor(frames:Frame[],edge:Edge,parallel=false,room?:XY):Route{
  const {a:i,b:j}=edge,a=frames[i],b=frames[j]
  if(!i){
    // Keep the same ports throughout a move. Changing sides mid-flight jumps across the card.
    const vertical=Math.abs(b.y-a.y)-(a.h+b.h)/2>=9
    return {vertical,side:!vertical||Math.abs(b.x-a.x)-(a.w+b.w)/2>18}
  }
  const sign=parallel?1:a.x*b.y-a.y*b.x>=0?1:-1
  const compact=Math.abs(a.x-b.x)-a.w<44&&Math.abs(a.y-b.y)-a.h<44
  const base=compact ? .72 : .32
  let best=base*sign,loss=Infinity
  const maxX=room?.x??Math.max(...frames.map(f=>Math.abs(f.x)+f.w/2))+15
  const maxY=room?.y??Math.max(...frames.map(f=>Math.abs(f.y)+f.h/2))+15
  for(const candidate of [base,.43,.54,.65,.84,1.08,1.45,1.9,.18,-.32,-.54,-.84,-1.08]){
    const bend=sign*candidate
    const c=control(a,b,bend)
    let penalty=Math.abs(candidate-base)+(candidate<0?2:0)
    for(let k=1;k<24;k++){
      const p=along(a,c,b,k/24)
      for(const [index,f] of frames.entries()){
        if(index!==i&&index!==j)penalty+=Math.max(0,12-gap(p,f))*8
      }
      penalty+=Math.max(0,Math.abs(p.x)-maxX,Math.abs(p.y)-maxY)
    }
    const middle=along(a,c,b,.5)
    const clearance=edge.inferred?20:10
    penalty+=Math.max(0,clearance-Math.min(gap(middle,a),gap(middle,b)))*5
    if(penalty<loss){loss=penalty;best=bend}
    if(loss===0)break
  }
  return loss>4?rail(frames,a,b):best
}

// Intersect the actual quadratic with the animated card bounds. Trimming a Bézier
// by its two parameters preserves both the tangent of the arrow and the curve.
function exitTime(a:Frame,c:XY,b:Frame,margin:number){
  let lo=0,hi=.5
  for(let k=0;k<13;k++){
    const t=(lo+hi)/2
    if(gap(along(a,c,b,t),a)<margin)lo=t
    else hi=t
  }
  return hi
}
function relation(a:Frame,b:Frame,bend:number):Trace|null{
  const c=control(a,b,bend)
  const lo=exitTime(a,c,b,5),hi=1-exitTime(b,c,a,5)
  if(hi-lo<.04)return null
  const start=along(a,c,b,lo),end=along(a,c,b,hi)
  if(gap(start,a)<4.99||gap(end,b)<4.99||Math.hypot(start.x-end.x,start.y-end.y)<16)return null
  const cp=mix(mix(a,c,lo),mix(c,b,lo),hi)
  return {d:'M'+point(start)+' Q'+point(cp)+' '+point(end),start,end,mid:along(start,cp,end,.5)}
}

function directory(a:Frame,b:Frame,{vertical,side}:Directory):Trace|null{
  const dx=b.x-a.x,dy=b.y-a.y
  const freeX=Math.abs(dx)-(a.w+b.w)/2,freeY=Math.abs(dy)-(a.h+b.h)/2
  if((vertical&&freeY<9)||(side&&freeX<9))return null
  const sx=Math.sign(dx),sy=Math.sign(dy)
  const start=vertical?
    {x:a.x+sx*a.w*.22*Math.min(1,Math.abs(dx)/100),y:a.y+sy*(a.h/2+3)}:
    {x:a.x+sx*(a.w/2+3),y:a.y+sy*a.h*.11}
  const end=side?{x:b.x-sx*(b.w/2+3),y:b.y-sy*b.h*.07}:
    {x:b.x-sx*b.w*.09,y:b.y-sy*(b.h/2+3)}
  const mid=mix(start,end,.5)
  const c1=vertical?{x:start.x,y:start.y+(end.y-start.y)*.57}:{x:mid.x,y:start.y}
  const c2=side?{x:end.x+(start.x-end.x)*.57,y:end.y}:{x:end.x,y:mid.y}
  return {d:'M'+point(start)+' C'+point(c1)+' '+point(c2)+' '+point(end),start,end,mid}
}

export function trace(a:Frame,b:Frame,route:Route){
  if(typeof route==='number')return relation(a,b,route)
  return 'vertical' in route?directory(a,b,route):rounded(a,b,route)
}
