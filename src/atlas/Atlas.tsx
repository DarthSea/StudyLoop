import {useReadings} from '../studio/Progress'
import {latestGrade as paperGrade} from '../model'
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {BookOpen,Bookmark,ChevronLeft,ChevronRight,FilePenLine,FileText,KeyRound,LibraryBig,Plus,RefreshCw,Search,Waypoints,X} from 'lucide-react'
import {useApp} from '../context'
import {Book} from '../design/Book'
import {formatError,type Scope,type State} from '../model'
import {Modal} from '../ui'
import {allow,getInfo,loadCatalog,loadDirectories,onAtlasReturn,readPosition,remember} from './client'
import {summarize,type AtlasPermission,type AtlasDirectory,type AtlasPoint,type AtlasSummary} from './model'
import {buildTree,childLabel,connections,levels,trail,withConnected,type Branch} from './catalog'
import Graph from './Graph'
import Reader,{ConceptEditor} from './Reader'
import Shelf from './Shelf'
import {Insignia} from './Insignia'
import {ConnectSection,ChatSync} from './ChatSync'
import './atlas.css'
import './reader.css'
import './learning.css'

function SearchDialog({tree,review,visit,close}:{tree:ReturnType<typeof buildTree>,review:boolean,visit:(node:Branch)=>void,close:()=>void}){
  const [query,set]=useState('')
  const [pending,filter]=useState(review)
  const [limit,more]=useState(40)
  const q=query.trim().toLowerCase()
  const matches=Array.from(tree.paths.values()).filter(n=>n.depth&&(!pending||n.summary?.pending)&&n.title.toLowerCase().includes(q))
  return <Modal title={'在「'+tree.root.title+'」中查找'} close={close}>
    <div className="at-find" onKeyDown={e=>{
      if(e.nativeEvent.isComposing||!['ArrowDown','ArrowUp','Enter'].includes(e.key))return
      const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.at-result'))
      if(e.key==='Enter'){
        if(e.target instanceof HTMLInputElement&&buttons.length)buttons[0].click()
        return
      }
      const index=buttons.indexOf(e.target as HTMLButtonElement)+(e.key==='ArrowDown'?1:-1)
      e.preventDefault()
      if(index<0)e.currentTarget.querySelector('input')?.focus()
      else buttons[index]?.focus()
    }}>
      <label className="at-search"><Search size={17}/><input autoFocus value={query} aria-label="搜索章节、小节或知识点"
        placeholder="搜索章节、小节或知识点" onChange={e=>{set(e.target.value);more(40)}}/>
        {query&&<button aria-label="清空搜索" onClick={()=>set('')}><X size={16}/></button>}</label>
      <div className="at-subhead"><small aria-live="polite">{matches.length} 条结果</small><button className="at-btn" aria-pressed={pending} onClick={()=>filter(!pending)}>仅看待核实</button></div>
      {!matches.length&&<p>{pending?'没有符合条件的待核实稿。':'没有找到匹配项，试试更短的关键词。'}</p>}
      {matches.slice(0,limit).map(n=><button className="at-result" key={n.path} onClick={()=>visit(n)}>
        <span>{n.title}{n.summary?.pending&&<small> · 待核实</small>}</span>
        <small>{[levels[n.depth],...trail(n).slice(1,-1).map(p=>p.title)].join(' / ')}</small>
      </button>)}
      {matches.length>limit&&<button className="at-btn" onClick={()=>more(v=>v+40)}>查看更多</button>}
    </div>
  </Modal>
}

const permissions=[['off','关闭','Agent 无法读取或提议本科目的知识点。'],
  ['read','只读','允许读取本科目已确认的讲解和关系。'],
  ['propose','只读与提议','另外允许新建和修订草稿。只有你能在网页确认收录。'],
  ['sync','学习同步','可读写学习记录摘要和提议讲解。每次明确要求同步时才记录。'],
  ['direct','聊天直接同步','包含学习同步。用 @StudyLoop 学新课或复习时，告诉它「学完了」就能记录。新讲解仍需你核实。']] as const
function AccessDialog({subject,mode,done,close}:{subject:Scope,mode:AtlasPermission,done:(p:AtlasPermission)=>void,close:()=>void}){
  const [choice,choose]=useState(mode)
  const [busy,pending]=useState(false)
  const [error,fail]=useState('')
  async function change(){
    pending(true)
    try{done(await allow(subject.id,mode,choice))}
    catch(e){fail(formatError(e));pending(false)}
  }
  return <Modal title="Agent 权限" close={()=>{if(!busy)close()}}>
    <div className="at-access">
      {document.querySelector('meta[name=studyloop-preview]')&&<p className="at-local">本机预览仅保存合成账号的设置，未连接外部 Agent。</p>}
      <p>此设置仅适用于「{subject.name}」。已授权访问本账号的 MCP 客户端共享这项权限。</p>
      {permissions.map(([v,title,desc])=><label key={v}>
        <input type="radio" name="atlas-allow" checked={choice===v} disabled={busy} onChange={()=>choose(v)}/>
        <span><b>{title}</b><small>{desc}</small></span></label>)}
      {(choice==='sync'||choice==='direct')&&<small>允许查看最近学习、自评及复习日期，记录新课、复习或更正。私人笔记、自评依据不会返回给客户端。</small>}
      <small>关闭后会拒绝后续访问，无法收回此前已读取的内容。更改这里的设置不会连接新客户端。</small>
      {error&&<p role="alert">{error}</p>}
      <footer className="at-form-foot"><button className="at-btn" onClick={close} disabled={busy}>取消</button>
        <button className="at-btn fill" disabled={busy||choice===mode} onClick={()=>void change()}>保存权限</button></footer>
    </div>
  </Modal>
}

function Papers({section}:{section:Branch}){
  const {state,go}=useApp()
  const readings=useReadings(state)
  const papers=state.papers.filter(p=>p.sectionId===section.id&&!p.archived&&p.chapterId===section.parent!.id&&p.subjectId===section.parent!.parent!.id)
  if(!papers.length)return null
  return <details className="at-papers">
    <summary><FileText size={16}/>同节练习 · {papers.length} 份<ChevronRight size={16}/></summary>
    {papers.map(p=>{
      const {draft,record}=readings.get(p.id)??{}
      const label=draft?'继续作答':record?paperGrade(state,record.id)?'查看成绩':'前往批改':'开始作答'
      return <button key={p.id} onClick={()=>go(draft?'attempt/'+draft.id:record?'results/'+record.id:'library/'+p.subjectId+'?paper='+p.id)}>{p.title} · {label}<ChevronRight size={15}/></button>
    })}
  </details>
}
function Directory({node,visit,canWrite,create,connected,conflict}:{node:Branch,visit:(n:Branch)=>void,canWrite:boolean,create:()=>void,conflict:boolean,
  connected:(path:AtlasDirectory)=>void}){
  const {go}=useApp()
  return <div className="at-directory">
    <div className="at-eyebrow"><Bookmark size={16}/>{levels[node.depth]}目录</div>
    <h2>{node.title}</h2>
    <p>{childLabel(node)}</p>
    <div className="at-list">
      {node.children.map((n,i)=><button key={n.path} title={n.title} onClick={()=>visit(n)}>
        <span data-depth={n.depth} data-tint={i%6}><Insignia title={n.title} index={i}/></span>
        <span><strong>{n.title}</strong>{n.depth<3&&<small>{childLabel(n)}</small>}{!!n.pending&&<small className="pending">{n.pending} 份待核实</small>}</span>
        <ChevronRight size={16}/>
      </button>)}
    </div>
    {!node.children.length&&<div className="at-empty">
      <Waypoints size={28}/><h3>还没有{levels[node.depth+1]}</h3>
      {node.depth<2&&<button className="at-btn" onClick={()=>go('library/'+trail(node)[0].id)}>去题库管理目录</button>}
    </div>}
    {node.depth===2&&(conflict?<p className="at-local">这个编号已关联到其他名称或路径。请核对本机目录再继续。</p>:
      canWrite?<button className="at-btn add-concept" onClick={create}><Plus size={16}/>新增知识点</button>:
      <ConnectSection section={node} connected={connected}/>)}
  </div>
}

function Empty({children}:{children:ReactNode}){
  const {go}=useApp()
  return <div className="at-empty">{children}<button className="at-btn" onClick={()=>go('atlas')}>返回书架</button></div>
}
type Options={syncing:boolean,syncError:string}
function Explorer({subject,route,cover,syncing,syncError,state,conflicts,connected}:{subject:Scope,route:string,cover?:DOMRect,
  state:State,conflicts:Set<string>,connected:(path:AtlasDirectory)=>void}&Options){
  const {go,toast,state:local}=useApp()
  const [items,setItems]=useState<AtlasSummary[]>()
  const [info,setInfo]=useState<Awaited<ReturnType<typeof getInfo>>>()
  const [error,fail]=useState('')
  const [retry,refresh]=useState(0)
  const [busy,work]=useState(true)
  const [modal,show]=useState<'search'|'review'|'permission'|'new'|''>(()=>route.endsWith('?pending')?'review':'')
  const path=route.split('?')[0]
  const book=useRef<HTMLSpanElement>(null),aside=useRef<HTMLElement>(null)
  const back=useRef<string[]>([])
  const tree=useMemo(()=>buildTree(state,subject,(items??[]).filter(p=>!conflicts.has(p.sectionId))),[state,subject,items,conflicts])
  const node=tree.paths.get(path)
  const relations=useMemo(()=>node?connections(node,tree.concepts):[],[node,tree])
  useEffect(()=>{
    let active=true
    work(true);fail('')
    Promise.all([getInfo(subject.id),loadCatalog(subject.id,()=>active)]).then(([meta,list])=>{
      if(active){setInfo(meta);setItems(list)}
    }).catch(e=>{if(active)fail(formatError(e))}).finally(()=>{if(active)work(false)})
    return ()=>{active=false}
  },[subject.id,retry,state.cloudImport?.cursor])
  useEffect(()=>onAtlasReturn(()=>refresh(v=>v+1)),[])
  useEffect(()=>{
    const hotkey=(e:KeyboardEvent)=>{
      if(e.key==='/'&&!e.isComposing&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!document.querySelector('dialog[open]')){
        e.preventDefault();show('search')
      }
    }
    window.addEventListener('keydown',hotkey)
    return ()=>window.removeEventListener('keydown',hotkey)
  },[])
  useLayoutEffect(()=>{
    const reduce=matchMedia('(prefers-reduced-motion: reduce)')
    if(!cover||!book.current||reduce.matches)return
    const rect=book.current.getBoundingClientRect()
    if(!rect.width||!cover.width)return
    const animation=book.current.animate([{transform:'translate('+(cover.left-rect.left)+'px,'+(cover.top-rect.top)+'px) scale('+cover.width/rect.width+')'},
      {transform:'none'}],{duration:160,easing:'cubic-bezier(.16,1,.3,1)'})
    const cancel=()=>animation.cancel()
    reduce.addEventListener('change',cancel,{once:true})
    return ()=>{reduce.removeEventListener('change',cancel);cancel()}
  },[])
  useLayoutEffect(()=>{
    if(!node||!aside.current)return
    const el=aside.current
    el.scrollTop=node.depth===3?0:Number(readPosition('scroll/'+path))||0
    if(node.depth===3)remember('last',node.path)
    document.querySelector('.at-bar nav [aria-current]')?.scrollIntoView({inline:'nearest',block:'nearest'})
    // Preserve the position even when React has already replaced the reader content.
    const saveScroll=()=>remember('scroll/'+path,String(el.scrollTop))
    el.addEventListener('scroll',saveScroll,{passive:true})
    return ()=>el.removeEventListener('scroll',saveScroll)
  },[node?.path])
  function navigate(destination:string){
    show('')
    if(destination!==path){
      back.current.push(path)
      if(back.current.length>100)back.current.shift()
      go(destination)
    }
  }
  function visit(target:Branch){navigate(target.path)}
  function previous(){
    let dest=back.current.pop()
    while(dest&&(!tree.paths.has(dest)||dest===path))dest=back.current.pop()
    go(dest??node?.parent?.path??'atlas')
  }
  function updated(p:AtlasPoint|null){
    if(!node)return
    show('')
    const id=p?.id??node.id
    setItems(rows=>{
      const next=rows?.filter(r=>r.id!==id)??[]
      if(p)next.push(summarize(p))
      return next.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
    })
    if(!p)go(node.parent!.path)
    else if(node.depth===2)navigate(node.path+'/'+p.id)
    toast(!p?'已退回草稿':p.draft||p.status==='draft'?'草稿已保存，核对后可确认收录':p.version===p.head?'已确认收录':'已退回草稿，保留原讲解')
  }
  const section=node?.depth===3?node.parent:node?.depth===2?node:undefined
  const canWrite=!!section&&!!info?.sections.includes(section.id)&&!conflicts.has(section.id)
  function connect(p:AtlasDirectory){
    connected(p)
    refresh(v=>v+1)
    toast('已连接这个小节，科目权限保持不变')
  }
  return <>
    <header className="at-bar">
      <button className="at-icon at-back" title="返回上一处" aria-label="返回上一处" onClick={previous}><ChevronLeft size={19}/></button>
      <nav aria-label="图谱路径">
        <button className="at-shelf-link" title="返回书架" onClick={()=>go('atlas')}><LibraryBig size={17}/>书架</button>
        {trail(node??tree.root).map(n=><span key={n.path}>
          <ChevronRight size={15}/>
          <button title={n.title} aria-current={n.path===path?'page':undefined} onClick={()=>visit(n)}>
            {!n.depth&&<span className="at-mini-book" ref={book}><Book subject={subject} ordinal={state.subjects.indexOf(subject)}/></span>}
            <span>{n.title}</span>
          </button>
        </span>)}
      </nav>
      <div className="at-bar-tools">
        {!!tree.root.pending&&<button className="at-btn pending" onClick={()=>show('review')}><FilePenLine size={16}/>{tree.root.pending} 待核实</button>}
        <button className="at-btn at-find-trigger" onClick={()=>show('search')} aria-label="查找本书"><Search size={16}/><span>查找本书</span><kbd>/</kbd></button>
        <button className="at-icon" aria-label="刷新图谱" title="刷新图谱" disabled={busy} onClick={()=>refresh(v=>v+1)}><RefreshCw size={16}/></button>
        <button className="at-icon at-access-button" aria-label="Agent 权限" title={'Agent 权限 · '+(permissions.find(p=>p[0]===info?.permission)?.[1]??'读取中')}
          disabled={!info} data-active={info&&info.permission!=='off'} onClick={()=>show('permission')}><KeyRound size={17}/><span>{info?.permission==='direct'?'聊天直接同步':info?.permission==='sync'?'学习同步':'Agent 权限'}</span></button>
      </div>
    </header>
    {(error||syncError)&&<p role="alert">{error||syncError} <button className="at-btn" onClick={()=>refresh(v=>v+1)}>重试</button></p>}
    {node&&info&&items?<div className="at-workbench">
      <Graph focus={node.summary?node.parent!:node} selected={node.summary?node:undefined} visit={visit} up={()=>visit(node.parent!)}/>
      <aside className="at-side" ref={aside} aria-label={node.summary?'知识点详情':'当前目录'} tabIndex={-1}>
        <div key={node.path} className="at-side-body">
          {node.summary?<Reader node={node} reload={retry} concepts={tree.concepts} relations={relations} visit={visit} updated={updated}/>:
            <Directory node={node} visit={visit} canWrite={canWrite} conflict={conflicts.has(node.id)} connected={connect} create={()=>show('new')}/>}
          {canWrite&&(!node.summary||node.summary.confirmed)&&<ChatSync node={node} mode={info.permission} grant={()=>show('permission')}/>}
          {section&&<Papers section={section}/>}
          {!node.depth&&local.subjects.some(s=>s.id===node.id)&&<button className="at-book-library" onClick={()=>go('library/'+node.id)}><BookOpen size={16}/>查看本科目题库<ChevronRight size={16}/></button>}
        </div>
      </aside>
    </div>:busy||syncing?<p role="status">正在读取图谱…</p>:<Empty>{error?'图谱暂时不可用。':'该目录已移动、归档或不存在。'}</Empty>}
    {(modal==='search'||modal==='review')&&<SearchDialog tree={tree} review={modal==='review'} visit={visit} close={()=>show('')}/>}
    {modal==='new'&&section&&<ConceptEditor section={section} concepts={tree.concepts} close={()=>show('')} updated={updated}/>}
    {modal==='permission'&&info&&<AccessDialog subject={subject} mode={info.permission} close={()=>show('')}
      done={permission=>{
        setInfo({...info,permission});show('')
        if(!canWrite||node?.summary&&!node.summary.confirmed)toast('已更新本科目的 Agent 权限')
      }}/>}
  </>
}
export default function Atlas({route,syncing,syncError}:{route:string}&Options){
  const {state,go}=useApp()
  const cover=useRef<DOMRect|undefined>(undefined)
  const id=route.split(/[/?]/)[1]
  const [paths,savePaths]=useState<AtlasDirectory[]>([])
  const [loading,wait]=useState(true)
  const [retry,again]=useState(0)
  const [error,fail]=useState('')
  const {catalog,conflicts}=useMemo(()=>withConnected(state,paths),[state,paths])
  useEffect(()=>{
    let live=true
    wait(true)
    loadDirectories(()=>live).then(p=>{if(live){savePaths(p);fail('')}})
      .catch(e=>{if(live)fail(formatError(e))}).finally(()=>{if(live)wait(false)})
    return ()=>{live=false}
  },[retry,!!id])
  const subject=catalog.subjects.find(s=>s.id===id&&!s.archived)
  return <div className="atlas">
    {error&&<p role="alert">{error} <button className="at-btn" onClick={()=>again(v=>v+1)}>重新读取连接</button></p>}
    {!!conflicts.size&&<p role="alert">本机与已连接的目录名称或归属不一致。请先在题库核对后再写入，冲突的小节暂不显示讲解。</p>}
    {!id?<Shelf state={catalog} syncing={syncing||loading} syncError={syncError}
    open={(path,rect)=>{cover.current=rect;go(path)}}/>:subject?
    <Explorer key={id} state={catalog} conflicts={conflicts} connected={p=>savePaths(items=>[...items.filter(row=>row.section.id!==p.section.id),p])} subject={subject} route={route} cover={cover.current} syncing={syncing||loading} syncError={syncError}/>:
    syncing||loading?<p>正在同步目录…</p>:<Empty>{syncError||'没有找到这门科目。'}</Empty>}</div>
}
