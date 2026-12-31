// <!-- Lucian UX/UI Prompt #092 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#092 -->
import {useState,useRef,useEffect,useLayoutEffect,useMemo,type ReactNode,type CSSProperties} from 'react'
import {ChevronDown, FilePlus, FileText} from 'lucide-react'
import {examTypes,names,latestGrade,type Paper,type Scope} from '../model'
import {useApp} from '../context'
import {readPhase,useReadings} from '../studio/Progress'
import {bindingTone} from '../studio/Volumes'
import {Empty} from '../ui'
import {ChapterPath} from './ChapterPath'
import './lucian-092.css'

type Props={
  selection:Scope[];select:(path:Scope[])=>void;catalog:Paper[];create:()=>void;archived:boolean
  children:(p:Paper)=>ReactNode
}
const norm=(q:string)=>q.toLowerCase().replace(/\s+/g,'')
const motion=()=>!matchMedia('(prefers-reduced-motion:reduce)').matches
const stagger=(i:number)=>({'--i':i} as CSSProperties)
function fits(p:Paper,path:Scope[]){
  return (!path[0]||p.subjectId===path[0].id)&&(!path[1]||p.chapterId===path[1].id)&&(!path[2]||p.sectionId===path[2].id)
}
// Suggest only titles or tags that exist in this library and differ by a single character.
function near(a:string,b:string){
  if(a.length<2||a.length>40||Math.abs(a.length-b.length)>1||a===b)return false
  let i=0
  while(i<a.length&&a[i]===b[i])i++
  return a.slice(i+Number(a.length>=b.length))===b.slice(i+Number(b.length>=a.length))
}

export function PaperSearch({selection,select,catalog,archived,children,create}:Props){
  const [raw,setRaw]=useState(''),[pathOpen,browse]=useState(false)
  const {state}=useApp()
  const readings=useReadings(state)
  const [kind,chooseKind]=useState(''),[status,chooseStatus]=useState(''),[questionType,chooseType]=useState('')
  const limited=!!(kind||status||questionType)
  const reset=()=>{chooseKind('');chooseStatus('');chooseType('')}
  const query=norm(raw)
  const input=useRef<HTMLInputElement>(null),count=useRef<HTMLElement>(null)
  const prevCount=useRef(-1),previous=useRef<Set<string>|null>(null)
  const [leaving,animateOut]=useState('')
  const timer=useRef(0)
  useEffect(()=>()=>clearTimeout(timer.current),[])
  const data=useMemo(()=>{
    const index=new Map([...state.subjects,...state.chapters,...state.sections].map(s=>[s.id,s.name]))
    return catalog.map(p=>({paper:p,keys:[p.title,...new Set(p.questions.flatMap(q=>q.tags)),
      ...[p.subjectId,p.chapterId,p.sectionId].map(id=>index.get(id)??'')].filter(Boolean).map(s=>({label:s,n:norm(s)}))}))
  },[catalog,state.subjects,state.chapters,state.sections]).filter(({paper:p})=>{
    const reading=readings.get(p.id),phase=readPhase(reading)
    if(kind&&p.kind!==kind||questionType&&!p.questions.some(q=>q.type===questionType))return false
    if(!status||status===phase)return true
    if(phase!=='已交卷'||!reading?.record)return false
    return status===(latestGrade(state,reading.record.id)?'已批改':'待批改')
  })
  const candidates=data.filter(d=>fits(d.paper,selection))
  const matches=({keys}:typeof data[number])=>!query||keys.some(k=>k.n.includes(query))
  const papers=candidates.filter(matches).map(d=>d.paper)
  const labels=selection.map(s=>s.name)
  const last=selection.at(-1)
  const scope=labels.join(' / ')||'全部试卷'
  const typo=query&&!papers.length?candidates.flatMap(d=>d.keys).find(k=>near(query,k.n))?.label:null
  useLayoutEffect(()=>{
    const n=papers.length
    previous.current=new Set(papers.map(p=>p.id))
    if(n===prevCount.current)return
    const up=n>prevCount.current
    prevCount.current=n
    if(motion())count.current?.animate([{transform:'translateY('+(up?8:-8)+'px)',opacity:0},{transform:'none',opacity:1}],
      {duration:160,easing:'cubic-bezier(.16,1,.3,1)'})
  })
  function type(value:string){
    setRaw(value)
    input.current?.focus({preventScroll:true})
  }
  function drop(depth:number){
    if(last&&motion()){
      clearTimeout(timer.current)
      animateOut(last.name)
      timer.current=window.setTimeout(()=>animateOut(''),330)
    }
    select(selection.slice(0,depth))
    input.current?.focus({preventScroll:true})
  }
  const relax:{label:string;amount:number;action:()=>void}[]=[]
  if(query&&!papers.length){
    let prior=0
    for(let depth=selection.length-1;depth>=0;depth--){
      const amount=data.filter(d=>fits(d.paper,selection.slice(0,depth))&&matches(d)).length
      if(amount>prior)relax.push({label:selection[depth].name,amount,action:()=>drop(depth)})
      prior=amount
    }
    if(candidates.length)relax.push({label:raw.trim(),amount:candidates.length,action:()=>type('')})
  }
  const hints=relax.sort((a,b)=>b.amount-a.amount).slice(0,2)
  const alternatives=query&&!papers.length&&!hints.length?[...new Set(data.flatMap(d=>d.keys.slice(1,2).map(k=>k.label)))].slice(0,3):[]
  let fresh=0
  return <section className="card course-papers" id="shelf-papers">
    <div className="section-head">
      <div className="paper-path">
        <h2><button type="button" aria-haspopup="dialog" className="path-trigger" aria-label={'选择章节，当前为'+scope}
          title={scope+' · 选择章节'} onClick={()=>browse(true)}><span>{scope}</span><ChevronDown size={16}/></button></h2>
        <div className="u092-meta"><span role="status"><b ref={count}>{papers.length}</b> 份</span></div>
      </div>
      <button className="btn" type="button" onClick={create}><FilePlus size={16}/>手动建卷</button>
    </div>
    <div className={'ux u092 paper-search'+(!papers.length?' no-match':'')}>
      <div className="bank-filter">
      <select aria-label="试卷类型" value={kind} onChange={e=>chooseKind(e.target.value)}><option value="">全部类型</option>{examTypes.map(k=><option key={k}>{k}</option>)}</select>
      <select aria-label="包含题型" value={questionType} onChange={e=>chooseType(e.target.value)}><option value="">全部题型</option>{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
      <select aria-label="作答状态" value={status} onChange={e=>chooseStatus(e.target.value)}><option value="">全部状态</option>{['未开始','进行中','已交卷','已批改','待批改'].map(k=><option key={k}>{k}</option>)}</select>
      {limited&&<button type="button" className="text-button" onClick={reset}>重置条件</button>}
    </div>
      <div className="u092-q">
        <svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M12.2 12.2L16 16"/></svg>
        <input className="u092-in" ref={input} type="search" value={raw} onChange={e=>setRaw(e.currentTarget.value)} placeholder="搜索试卷、科目、章节或知识点" aria-label="搜索试卷" autoComplete="off"/>
        <button className="u092-x" type="button" aria-label="清空搜索" hidden={!raw} onClick={()=>type('')}>
          <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>
        </button>
      </div>
      {query&&(last||leaving||typo)&&<div className="u092-fs" role="group" aria-label="当前筛选">
        {leaving&&<button disabled className="u092-ch out" aria-hidden="true"><span>{leaving}</span></button>}
        {last&&<button type="button" key={last.id} className="u092-ch in" aria-label={'取消筛选 '+last.name} onClick={()=>drop(selection.length-1)}>
          <span>{last.name}</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5l6 6M11 5l-6 6"/></svg></button>}
        {typo&&<button type="button" className="u092-typo" onClick={()=>type(typo)}>试试「{typo}」</button>}
        {last&&<button className="u092-rs" type="button" onClick={()=>drop(0)}>
          <svg viewBox="0 0 13 13" aria-hidden="true"><path d="M2.5 6.5a4 4 0 1 0 1.2-2.9M2.5 1.8v2.4h2.4"/></svg>全部科目
        </button>}
      </div>}
      <div className="bank-subjects" role="group" aria-label="快速选择科目">
        <button type="button" aria-pressed={!selection.length} onClick={()=>select([])}>全部</button>
        {state.subjects.map((s,i)=>(archived||!s.archived)&&<button type="button" key={s.id} data-cloth={bindingTone(s,i)} aria-pressed={s.id===selection[0]?.id} onClick={()=>select([s])}>{s.name}</button>)}
      </div>
      <div className="u092-area">
        {!!papers.length&&<div className="u092-grid paper-list" aria-label="试卷搜索结果">
          {papers.map(p=>{
            const show=previous.current!==null&&!previous.current.has(p.id)&&fresh<4
            return <div key={p.id} id={'paper-'+p.id} tabIndex={-1} className={'u092-tile paper-row'+(show?' new':'')} style={show?stagger(fresh++):undefined}
              onAnimationEnd={e=>{if(e.target===e.currentTarget)e.currentTarget.classList.remove('new')}}>{children(p)}</div>
          })}
        </div>}
        {!papers.length&&!query&&<Empty icon={<FileText size={24}/>} title={limited?'当前条件下没有试卷':'这里还没有试卷'} text={limited?'调整类型、题型或作答状态，或重置条件。':'可以导入 AI 生成的试卷，或手动创建。'}/>}
        {!papers.length&&query&&<div className="u092-none">
          <div className="u092-art" aria-hidden="true"><svg viewBox="0 0 150 92"><path className="u092-shelf" d="M8 30h134M8 56h134M8 82h134"/><g className="u092-lens"><circle cx="34" cy="38" r="20"/><path className="gl" d="M24 30a12 12 0 0 1 8-5"/><path d="M48 52l14 14"/></g></svg></div>
          <p className="u092-nt">没有找到「{raw.trim()}」</p>
          <p className="u092-ns">{hints.length?'取消一项筛选，看看能找到哪些试卷。':alternatives.length?'在全部科目中试试这些知识点。':'请换个关键词，或清空搜索。'}</p>
          <div className={'u092-sgs'+(!hints.length?' pop':'')}>
            {hints.map((h,i)=><button type="button" key={i} className="u092-sg" style={stagger(i)} onClick={h.action} aria-label={'取消 '+h.label+'，查看 '+h.amount+' 份试卷'}>
              <s>{h.label}</s><span>查看 <b>{h.amount} 份试卷</b></span><svg viewBox="0 0 15 15" aria-hidden="true"><path d="M3 7.5h9M8.5 4l3.5 3.5L8.5 11"/></svg>
            </button>)}
            {alternatives.map((word,i)=><button type="button" key={word} className="u092-sg" style={stagger(i)} onClick={()=>{select([]);type(word)}}>{word}</button>)}
          </div>
        </div>}
      </div>
    </div>
    {pathOpen&&<ChapterPath selection={selection} select={select} archived={archived} close={()=>browse(false)}/>}
  </section>
}
