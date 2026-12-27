// <!-- Lucian UX/UI Prompt #047 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#047 -->
import {useEffect,useLayoutEffect,useMemo,useRef,useState,useId} from 'react'
import {daysFrom} from './subjects'
import type {Row} from '../analytics'
import {isAnswered} from '../model'

const periods=[7,14,30,90]
type Point=[number,number]
function curve(p:Point[]){
  let d='M'+p[0][0]+','+p[0][1]
  for(let i=0;i<p.length-1;i++){
    const a=p[i-1]||p[i], b=p[i], c=p[i+1], e=p[i+2]||c
    d+='C'+(b[0]+(c[0]-a[0])/6).toFixed(1)+','+(b[1]+(c[1]-a[1])/6).toFixed(1)+' '+(c[0]-(e[0]-b[0])/6).toFixed(1)+','+(c[1]-(e[1]-b[1])/6).toFixed(1)+' '+c[0].toFixed(1)+','+c[1].toFixed(1)
  }
  return d
}
function series(rows:Row[],date:Date,days:number){
  const start=new Date(date);start.setHours(0,0,0,0)
  const lo=+daysFrom(start,1-days),prev=+daysFrom(start,1-2*days)
  const exams=new Map<string,{count:number;right:number;when:number}>()
  let count=0,right=0,prevCount=0,prevRight=0
  for(const row of rows) {
    if(!row.result||!row.attempt.submittedAt)continue
    const when=+new Date(row.attempt.submittedAt)
    if(when<prev)continue
    const correct=Number(!row.wrong&&isAnswered(row.answer))
    if(when<lo){prevCount++;prevRight+=correct;continue}
    const key=row.attempt.id
    const record=exams.get(key)??{count:0,right:0,when}
    record.count++;record.right+=correct
    exams.set(key,record)
    count++;right+=correct
  }
  const values=[...exams.values()].sort((a,b)=>a.when-b.when).map(v=>v.right/v.count)
  const v=count?100*right/count:0
  const p=prevCount&&count?v-100*prevRight/prevCount:0
  return {count,v,p,pts:values.length>1?values:[values[0]||0,values[0]||0],compared:prevCount>0&&count>0,
    label:'近 '+days+' 天的答题正确率 · '+count+' 道已批改',
    description:'按交卷先后，每份试卷的正确率依次为 '+values.map(n=>(n*100).toFixed(1)+'%').join('，')}
}
function resample(points:number[],count:number){
  return Array.from({length:count},(_,i)=>{
    const at=i*(points.length-1)/(count-1),a=Math.floor(at),k=at-a
    return points[a]*(1-k)+(points[a+1]??points[a])*k
  })
}
export function Trend({rows,date}:{rows:Row[];date:Date}){
  const gid='mist'+useId().replace(/[^a-zA-Z0-9_-]/g,'')
  const [cur,change]=useState(2)
  const seg=useRef<HTMLDivElement>(null)
  const line=useRef<SVGPathElement>(null)
  const num=useRef<HTMLSpanElement>(null)
  const pct=useRef<HTMLSpanElement>(null)
  const area=useRef<SVGPathElement>(null)
  const dot=useRef<SVGCircleElement>(null)
  const halo=useRef<SVGCircleElement>(null)
  const current=useRef(2)
  const data=useMemo(()=>periods.map(n=>series(rows,date,n)),[rows,date])
  const d=data[cur]
  const shown=useRef({v:0,p:0,pts:d.pts.map(()=>.15)})
  useLayoutEffect(()=>{
    const bar=seg.current!,knob=bar.querySelector<HTMLElement>('.u047-knob')!,option=bar.querySelectorAll('button')[cur]
    const dir=cur-current.current
    function place(delta:number){
      bar.classList.toggle('go-r',delta>0)
      bar.classList.toggle('go-l',delta<0)
      knob.style.setProperty('--l',option.offsetLeft+'px')
      knob.style.setProperty('--r',bar.clientWidth-option.offsetLeft-option.offsetWidth+'px')
    }
    place(dir)
    current.current=cur
    const resize=()=>place(0)
    const observer=new ResizeObserver(()=>{if(!dir||!option.offsetWidth||knob.style.getPropertyValue('--l')==='0px')resize()})
    observer.observe(bar)
    window.addEventListener('resize',resize)
    return ()=>{observer.disconnect();window.removeEventListener('resize',resize)}
  },[cur])
  useEffect(()=>{
    let raf=0,t0=0
    const reduce=matchMedia('(prefers-reduced-motion:reduce)')
    const from={...shown.current,pts:resample(shown.current.pts,d.pts.length)}
    function paint(k:number){
      if(!line.current)return
      const e=1-Math.pow(1-k,4)
      const v=from.v+(d.v-from.v)*e, p=from.p+(d.p-from.p)*e
      const pts=from.pts.map((n,i)=>n+(d.pts[i]-n)*e)
      shown.current={v,p,pts}
      const points=pts.map((n,i):Point=>[i*350/(pts.length-1),140-Math.max(.05,Math.min(.98,n))*120])
      const path=curve(points),last=points[points.length-1]
      line.current.setAttribute('d',path)
      area.current!.setAttribute('d',path+'L350,150L0,150Z')
      for(const c of [dot.current!,halo.current!]){
        c.setAttribute('cx',String(last[0]));c.setAttribute('cy',String(last[1]))
      }
      num.current!.textContent=d.count?v.toFixed(1)+'%':'—'
      pct.current!.textContent=Math.abs(p).toFixed(1)+' 个百分点'
    }
    function step(now:number){
      if(!t0)t0=now
      const k=reduce.matches?1:Math.min(1,(now-t0)/750)
      paint(k)
      if(k<1)raf=requestAnimationFrame(step)
    }
    if(reduce.matches)paint(1)
    else raf=requestAnimationFrame(step)
    return ()=>cancelAnimationFrame(raf)
  },[d])
  return <div className="ux u047">
    <div className="u047-seg" role="radiogroup" aria-label="统计周期" ref={seg}>
      <span className="u047-knob" aria-hidden="true"/>
      {periods.map((n,i)=><button key={n} className="u047-opt" type="button" role="radio" tabIndex={i===cur?0:-1}
        aria-checked={i===cur} onClick={()=>change(i)} onKeyDown={ev=>{
          const dir=['ArrowRight','ArrowDown'].includes(ev.key)?1:['ArrowLeft','ArrowUp'].includes(ev.key)?-1:0
          if(dir){ev.preventDefault();const next=(i+dir+4)%4;change(next);seg.current!.querySelectorAll('button')[next].focus()}
        }}>{n} 天</button>)}
    </div>
    <div className="u047-lab">{d.label}</div>
    <div className="u047-row">
      <span className="u047-num" ref={num} aria-hidden="true"/>
      <span className={'u047-chg'+(d.p<0?' down':'')} hidden={!d.compared||Math.abs(d.p)<.05}
        title={'与前 '+periods[cur]+' 天相比'} aria-label={'和上一周期相比'+(d.p<0?'下降':'上升')+Math.abs(d.p).toFixed(1)+' 个百分点'}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5L6 4l3.5 3.5"/></svg><span ref={pct}/>
      </span>
    </div>
    <span role="status" className="sr-only">{d.count?d.label+'，'+d.v.toFixed(1)+'%。'+d.description:'这段时间暂无已批改的试卷'}</span>
    <div className="u047-chart" aria-hidden="true" title={d.description}>
      <svg viewBox="0 0 350 150" preserveAspectRatio="xMidYMax meet" style={{visibility:d.count?'visible':'hidden'}}>
        <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{stopColor:'var(--ux-accent)',stopOpacity:.28}}/><stop offset="1" style={{stopColor:'var(--ux-accent)',stopOpacity:0}}/></linearGradient></defs>
        <g className="u047-grid"><line x1="0" x2="350" y1="40" y2="40"/><line x1="0" x2="350" y1="85" y2="85"/></g>
        <path className="u047-area" ref={area} fill={'url(#'+gid+')'}/>
        <path className="u047-line" ref={line}/>
        <circle className="u047-halo" ref={halo} r="9"/>
        <circle className="u047-dot" ref={dot} r="5.5"/>
      </svg>
      {!d.count&&<p className="no-chart">这段时间还没有批改记录</p>}
    </div>
  </div>
}
