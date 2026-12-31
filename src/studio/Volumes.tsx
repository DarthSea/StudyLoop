import {useMemo,useState,type CSSProperties} from 'react'
import {ArrowRight,ChevronDown,FolderOpen} from 'lucide-react'
import {bind} from '../design/Bindings'
import {useApp} from '../context'
import {archivedPaper,type Scope} from '../model'
import './volumes.css'

const inks=['azure','fern','iris','honey','clay','slate','moss','lilac']
export function bindingTone(subject:Scope,ordinal:number){
  const {motif}=bind(subject,ordinal)
  if(subject.name.includes('马克思'))return 'clay'
  switch(motif){
    case 'graph':return 'azure'
    case 'logic':return 'fern'
    case 'chip':return 'iris'
    case 'tree':return 'honey'
    case 'wave':return 'azure'
    case 'curve':case 'planes':return 'honey'
    case 'shell':return 'moss'
    case 'space':return 'slate'
    case 'nets':case 'pages':return 'clay'
    default:return inks[Array.from(subject.name).reduce((n,c)=>(n*31+c.codePointAt(0)!)>>>0,0)%inks.length]
  }
}
function Motif({tone}:{tone:string}){
 return <svg className="folio-mark" viewBox="0 0 180 148" fill="none" stroke="currentColor" strokeWidth="3.5" aria-hidden="true">
  {tone==='azure'?<><circle cx="154" cy="118" r="77"/><circle cx="154" cy="118" r="54" strokeWidth="1.5"/></>:
   tone==='fern'||tone==='moss'?<><path d="M32 160 106 30l79 42v96"/><path d="M58 160 113 57l72 39" strokeWidth="1.5"/></>:
   tone==='iris'||tone==='lilac'?<g transform="rotate(45 151 118)"><rect x="85" y="52" width="132" height="132" rx="2"/><rect x="107" y="74" width="88" height="88" rx="2" strokeWidth="1.5"/></g>:
   tone==='honey'?<><path d="M47 176V130Q47 35 141 35H203V176"/><path d="M68 176V130Q68 56 141 56H203" strokeWidth="1.5"/></>:
   tone==='clay'?<><path d="M14 170 138 20l56 55"/><path d="M70 172 138 87l56 55" strokeWidth="2"/></>:
   <><ellipse cx="139" cy="123" rx="98" ry="61" transform="rotate(-42 139 123)"/><path d="M40 139 118 61l66 66" strokeWidth="2"/></>}
 </svg>
}
export function Edition({subject,ordinal}:{subject:Scope;ordinal:number}){
 const {title,subtitle,number,hue}=bind(subject,ordinal)
 const tone=bindingTone(subject,ordinal)
 const length=Array.from(title).reduce((n,c)=>n+(/[ -~]/.test(c)?.55:1),0)
 const shortTitle=title==='计算机系统基础'?<>计算机<br/>系统基础</>:title==='马克思主义基本原理'?<>马克思主义<br/>基本原理</>:title
 return <span className={'folio ink-'+hue} data-cloth={tone} aria-hidden="true">
    <span className="folio-cloth">
      <span className="folio-caption">{subtitle||(/马克思/.test(title)?'Marxism':'StudyLoop　/　'+number)}</span>
      <span className="folio-name" data-length={length>14?'long':length>10?'medium':'normal'}>{shortTitle}</span>
      <Motif tone={tone}/>
      <span className="folio-edge"/>
    </span>
  </span>
}
export function Volumes({hosted}:{hosted:boolean}){
 const {state,go}=useApp()
 const [more,show]=useState(false)
 const entries=useMemo(()=>{
   const submitted=new Set(state.attempts.filter(a=>a.submittedAt&&!a.retryOf).map(a=>a.examId))
   const active=state.papers.filter(p=>!archivedPaper(state,p))
   return state.subjects.map((subject,ordinal)=>{
     const papers=active.filter(p=>p.subjectId===subject.id)
     const done=papers.filter(p=>submitted.has(p.id)).length
     return {subject,ordinal,done,total:papers.length}
   }).filter(({subject})=>!subject.archived)
 },[state])
 return <section className="room-shelf" aria-label="我的书架">
   <div className="room-shelf-head">
    <div><h2>我的书架</h2><p>{entries.length?entries.length+' 门科目 · 按已交卷的试卷统计进度':'在题库创建科目，书封会自动生成。'}</p></div>
    <div className="actions"><button className="btn" onClick={()=>go('library')}>进入题库<ArrowRight size={15}/></button>
      {hosted&&<button className="btn" onClick={()=>go('materials')}><FolderOpen size={16}/>资料库</button>}</div>
   </div>
   <div className="room-volumes">
     {(more?entries:entries.slice(0,5)).map(({subject,ordinal,total,done})=>{
       const progress=total?Math.round(100*done/total):0
       return <button type="button" className="room-volume" data-cloth={bindingTone(subject,ordinal)} key={subject.id}
        title={subject.name+' · '+done+' / '+total+' 份已交卷'} aria-label={subject.name+'，已交卷 '+done+' / '+total+' 份，进入科目'}
        onClick={()=>go('library/'+subject.id)}>
        <Edition subject={subject} ordinal={ordinal}/>
        <span className="folio-title">{subject.name}</span>
        <span className="folio-progress"><b>{total?progress+'%':'—'}</b><span>{total?done+' / '+total+' 份':'暂无试卷'}</span></span>
        <span className="folio-meter" aria-hidden="true"><i style={{width:progress+'%'} as CSSProperties}/></span>
       </button>
     })}
   </div>
   {entries.length>5&&<button type="button" className="shelf-expand" aria-expanded={more} onClick={()=>show(!more)}>{more?'收起书架':'展开全部 '+entries.length+' 门科目'}<ChevronDown size={15}/></button>}
 </section>
}
