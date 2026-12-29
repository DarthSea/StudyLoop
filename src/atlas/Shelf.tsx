import {useEffect,useLayoutEffect,useState} from 'react'
import {BookOpen,Bookmark,LibraryBig,Search,LayoutGrid,List,Network,X} from 'lucide-react'
import {Book} from '../design/Book'
import {useApp} from '../context'
import {formatError,type State} from '../model'
import {counts,onAtlasReturn,readPosition,remember} from './client'

export default function Shelf({state,syncing,syncError,open}:{state:State,syncing:boolean,syncError:string,open:(path:string,cover?:DOMRect)=>void}){
  const {go}=useApp()
  const [stats,setStats]=useState<Awaited<ReturnType<typeof counts>>>()
  const [failure,setFailure]=useState('')
  const [query,search]=useState(()=>readPosition('search'))
  const [list,setList]=useState(()=>readPosition('list')==='yes')
  const [retry,setRetry]=useState(0)
  const subjects=state.subjects.filter(s=>!s.archived)
  const volumes=subjects.filter(s=>s.name.toLowerCase().includes(query.toLowerCase().trim()))
  const last=readPosition('last')
  useEffect(()=>onAtlasReturn(()=>setRetry(v=>v+1)),[])
  useEffect(()=>{
    let live=true
    counts().then(data=>{if(live){setStats(data);setFailure('')}}).catch(e=>{if(live)setFailure(formatError(e))})
    return ()=>{live=false}
  },[retry])
  useLayoutEffect(()=>{
    if(!subjects.length)return
    const id=last.split('/')[1]
    const button=document.querySelector<HTMLButtonElement>('.atlas-volume[data-resume="true"]')
    if(id&&button)button.focus({preventScroll:true})
    window.scrollTo(0,Number(readPosition('shelfTop'))||0)
  },[!!subjects.length])
  function visit(path:string,rect?:DOMRect){
    remember('shelfTop',String(window.scrollY))
    open(path,rect)
  }
  return <div className="atlas-shelf">
    <header className="atlas-shelf-header">
      <div><div className="at-eyebrow"><LibraryBig size={17}/>科目书架</div>
        <h1>知识图谱</h1><p>打开一本书，沿着章节和小节，探索知识点之间的联系。</p></div>
      <div className="atlas-shelf-tools">
        <label className="at-search"><Search size={17}/><input aria-label="搜索科目" placeholder="搜索科目" value={query}
          onChange={e=>{search(e.target.value);remember('search',e.target.value)}}/>
          {query&&<button aria-label="清空搜索" onClick={()=>{search('');remember('search','')}}><X size={15}/></button>}</label>
        <div className="at-segment" role="group" aria-label="书架视图">
          {[LayoutGrid,List].map((Icon,i)=><button key={i} title={i?'列表视图':'封面视图'} aria-label={i?'列表视图':'封面视图'}
            aria-pressed={list===!!i} onClick={()=>{setList(!!i);remember('list',i?'yes':'no')}}><Icon size={17}/></button>)}
        </div>
      </div>
    </header>
    {(failure||syncError)&&<p role="alert">{failure||syncError} <button className="btn" onClick={()=>setRetry(v=>v+1)}>重试</button></p>}
    {volumes.length>0?<div className={'atlas-volumes'+(list?' list':'')}>
      {volumes.map(subject=>{
        const chapters=state.chapters.filter(c=>!c.archived&&c.subjectId===subject.id)
        const sections=state.sections.filter(s=>!s.archived&&chapters.some(c=>c.id===s.chapterId))
        const meta=stats?.find(x=>x.id===subject.id)
        const path='atlas/'+subject.id
        const resume=last.startsWith(path+'/')&&chapters.some(c=>c.id===last.split('/')[2])
        return <article className="atlas-book" key={subject.id}>
          <button className="atlas-volume" data-resume={last.split('/')[1]===subject.id} aria-label={'打开'+subject.name+'知识图谱'}
            onClick={e=>visit(path,e.currentTarget.querySelector('svg')?.getBoundingClientRect())}
            onKeyDown={e=>{
              const pos=volumes.indexOf(subject)
              const next=e.key==='ArrowRight'?pos+1:e.key==='ArrowLeft'?pos-1:e.key==='Home'?0:e.key==='End'?volumes.length-1:-1
              if(next>=0&&next<volumes.length){e.preventDefault();document.querySelectorAll<HTMLButtonElement>('.atlas-volume')[next]?.focus()}
            }}>
            <span className="at-jacket"><Book subject={subject} ordinal={state.subjects.indexOf(subject)}/></span>
            <span className="at-description"><strong>{subject.name}</strong>
              <span className="at-quantities"><span>{chapters.length} 章</span><span>{sections.length} 节</span>{stats&&<span>{meta?.total??0} 个知识点</span>}</span></span>
            <span className="at-enter"><Network size={16}/>探索图谱</span>
          </button>
          {(resume||!!meta?.pending)&&<div className="at-resume">
            {resume&&<button onClick={()=>visit(last)}><Bookmark size={15}/>继续阅读</button>}
            {!!meta?.pending&&<button onClick={()=>visit(path+'?pending')}>{meta.pending} 份待核实</button>}
          </div>}
        </article>
      })}
    </div>:<div className="at-empty"><BookOpen size={30}/>
      <h2>{syncing?'正在同步目录…':query?'没有找到这门科目':'书架还是空的'}</h2>
      {!syncing&&<button className="btn" onClick={()=>{if(query){search('');remember('search','')}else go('library')}}>{query?'清空筛选':'去题库添加科目'}</button>}
    </div>}
  </div>
}
