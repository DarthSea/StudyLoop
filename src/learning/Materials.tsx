import {Sources,SourceLine} from './Sources'
import type {SourceSite} from './webSource'
import {LayoutGrid,List,BookOpen} from 'lucide-react'
import {useMorph} from '../studio/useMorph'
import './collection.css'
import {useEffect,useState,useRef} from 'react'
import {UploadCloud,Search,FileText,Image,FileType2,Trash2,Download,ChevronLeft,ChevronRight,BookOpenText,PanelTopOpen,PenLine,FileArchive,MessageSquareText,Expand,Shrink,ChevronDown,Paperclip,BookMarked,ArrowUpRight} from 'lucide-react'
import {Hero,Dialog} from './Common'
import {z} from 'zod'
import {bundle,download,original} from './documents'
import {categories,bytes,totalBytes,pageName,materialList,searchResult,reference,maxFiles,indexQuota,type Material,type Draft,type PageInfo} from './material'
import {useApp} from '../context'
import {ImportPage} from '../import'
import {service} from './client'
import './materials.css'
import {Storage} from './Storage'
import {Upload} from './Upload'
import {Reader} from './Reader'
import {ScanPage,clearScanDrafts} from './ScanPage'
import {Citation} from './Citation'
type Mode='sources'|'upload'|'edit'|'remove'|'drafts'|'cite'|'chat'|null
type Hit=z.infer<typeof searchResult>
function Icon({doc}:{doc:Material}){
  const t=doc.format,Glyph=t==='图片'?Image:t==='PDF'?FileText:FileType2
  return <span className="file-icon" data-type={t}><Glyph size={21} strokeWidth={1.7}/></span>
}
export default function Materials({focus,position}:{focus?:string;position:number}){
  const {toast:notify}=useApp()
  const [all,update]=useState<Material[]>([]),[drafts,setDrafts]=useState<Draft[]>([]),[available,enable]=useState(false)
  const [loading,start]=useState(true),[failed,report]=useState(''),[working,busy]=useState(false)
  const [query,search]=useState(''),[kind,category]=useState(''),[subject,choose]=useState(''),[year,chooseYear]=useState('')
  const [selected,select]=useState(focus??''),[page,go]=useState(Number.isInteger(position)&&position>0?position:1)
  const [info,setInfo]=useState<PageInfo|null>(null),[hits,find]=useState<Hit[]>([]),[pending,wait]=useState(false)
  const [site,setSite]=useState<SourceSite>()
  const [mode,open]=useState<Mode>(null),[zoom,expand]=useState(false),[packing,pack]=useState('')
  const [remove,target]=useState<Material>(),[discard,confirm]=useState<Draft>(),[creating,create]=useState<Draft>()
  const detail=useRef<HTMLElement>(null)
  const surface=useRef<HTMLDivElement>(null)
  const shelf=useRef<HTMLDivElement>(null)
  const {list,switchView}=useMorph(shelf)
  const [reading,read]=useState(!!focus)
  const [format,chooseFormat]=useState('')
  const prior=useRef(0)
  function enterReader(){
    if(!reading)prior.current=window.scrollY
    read(true)
  }
  function back(){
    read(false);expand(false)
    requestAnimationFrame(()=>{
      shelf.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true})
      window.scrollTo({top:prior.current})
    })
  }
  useEffect(()=>{
    if(reading&&!loading)requestAnimationFrame(()=>{
      detail.current?.focus({preventScroll:true})
      if(!matchMedia('(max-width:800px)').matches)window.scrollTo({top:0})
    })
  },[reading,loading])
  const readyFiles=all.filter(m=>m.status==='ready'),other=all.filter(m=>m.status!=='ready'),term=query.trim().toLowerCase()
  const match=(id:string)=>hits.find(h=>h.id===id)
  const files=readyFiles
  const filtered=files.filter(m=>(!format||m.format===format)&&(!kind||m.kind===kind)&&(!subject||m.subject===subject)&&(!year||m.year===year)&&
    (!term||match(m.id)||term.split(/\s+/).every(word=>[m.title,m.filename,m.subject,m.kind,m.year,m.chapter,m.format,m.webSource?.name].join(' ').toLowerCase().includes(word))))
  const current=filtered.find(f=>f.id===selected)??(focus===selected&&!files.some(f=>f.id===focus)?undefined:filtered[0])
  const pageNo=current?.id===selected&&page<=current.count?page:match(current?.id??'')?.position??1
  function reset(){chooseFormat('');search('');choose('');chooseYear('');category('');find([])}
  const close=()=>{if(!working){open(null);target(undefined);confirm(undefined);setSite(undefined)}}
  function locate(id:string,n=1,scroll=true){
    if(!files.some(f=>f.id===id)){notify('找不到原件，可能已移除。',true);return}
    enterReader();select(id);go(n);expand(false)
    if(scroll&&matchMedia('(max-width:800px)').matches)requestAnimationFrame(()=>detail.current?.scrollIntoView({block:'start'}))
  }
  async function load(){
    start(true);report('')
    try{
      const data=await service('materials','list',{},materialList)
      update(data.files);setDrafts(data.drafts);enable(data.available)
    }catch(e){report(e instanceof Error?e.message:'资料库暂时不可用。')}
    finally{start(false)}
  }
  useEffect(()=>{void load()},[])
  useEffect(()=>{
    find([])
    if(!term){wait(false);return}
    let active=true
    wait(true)
    const timer=setTimeout(async()=>{
      try{
        const {hits}=await service('materials','search',{query:term},z.object({hits:z.array(searchResult)}))
        if(active){find(hits);const h=hits.find(x=>x.id===selected);if(h)go(h.position)}
      }catch{if(active)notify('正文搜索不可用，当前仅匹配资料信息。',true)}
      finally{if(active)wait(false)}
    },320)
    return ()=>{active=false;clearTimeout(timer)}
  },[term,all])
  const selectedKey=(current?.id??'')+'-'+pageNo
  const [resolvedKey,resolved]=useState('')
  const ready=resolvedKey===selectedKey&&info
  const changePage=(n:number)=>{
    if(!current)return
    if(!Number.isInteger(n)||n<1||n>current.count){
      notify('请输入 1 到 '+current.count+' 之间的整数。',true)
      return
    }
    select(current.id);go(n)
  }
  function added(m:Material){
    const exists=files.some(f=>f.id===m.id)
    update(exists?all.map(f=>f.id===m.id?m:f):[m,...all])
    if(exists)setDrafts(drafts.map(d=>d.file===m.id?{...d,name:m.title,location:'《'+m.title+'》 · '+pageName(m,d.page)}:d))
    enterReader();close();reset();select(m.id);go(exists?pageNo:1);expand(false)
    notify((exists?'已更新':'已保存')+'「'+m.title+'」')
  }
  async function exportAll(){
    pack('正在打包')
    try{await bundle(files,drafts,pack);notify('已生成含原件、索引和试题草稿的本地 ZIP。')}
    catch{notify('导出未完成。请刷新后重试，或分别下载原件。',true)}
    finally{pack('')}
  }
  async function fetchFile(m:Material){
    busy(true)
    try{download(await original(m),m.filename)}
    catch(e){notify(e instanceof Error?e.message:'无法下载原件。',true)}
    finally{busy(false)}
  }
  async function removeItem(){
    busy(true)
    try{
      const key=remove?{id:remove.id,revision:remove.revision}:{id:discard!.id}
      await service('materials',remove?'remove':'discard',key,z.object({deleted:z.boolean()}))
      if(remove){
        clearScanDrafts(remove)
        update(all.filter(f=>f.id!==remove.id));setDrafts(drafts.filter(d=>d.file!==remove.id));reset();select('');go(1);expand(false);read(false)
        notify('云端原件和关联索引已删除。')
      }else{setDrafts(drafts.filter(d=>d.id!==discard!.id));notify('草稿已删除。')}
      open(remove?null:'drafts')
    }catch(e){notify(e instanceof Error?e.message:'删除未完成。',true);open(null);await load()}
    finally{busy(false);target(undefined);confirm(undefined)}
  }
  const subjects=[...new Set(files.map(m=>m.subject))],years=[...new Set(files.map(m=>m.year).filter(Boolean))].sort().reverse()
  const removeCount=drafts.filter(d=>d.file===remove?.id).length
  const from=files.find(f=>f.id===creating?.file)
  if(creating&&from)return <div className="flow draft-editor"><div className="actions"><button className="btn" onClick={()=>{create(undefined);open('drafts')}}><ChevronLeft size={16}/>返回试题草稿</button>
    <small>请补全独立解题所需的条件和目录，预览确认后保存到当前设备的题库。</small></div>
    <ImportPage params={new URLSearchParams()} prepared={{name:from.title,subject:from.subject,chapter:from.chapter,text:creating.text,citations:[reference(from,creating.page,creating.type)]}}/></div>
  return <div className="learning"><div className="lab">
    <Hero title="云端资料库" tag="私人资料 · 仅自己可见" summary={loading?'正在读取资料目录…':failed?'暂时无法读取目录。':files.length?'共 '+files.length+' 份资料，覆盖 '+subjects.length+' 门科目。可检索正文，按页或段落引用。':'保存讲义、试卷与笔记，从原文开始练习。'}>
      <button className="btn" onClick={()=>open('sources')}><BookOpen size={16}/>资料来源</button>
        <button className="btn primary" disabled={loading||!!failed||!available||!!packing} onClick={()=>open('upload')}><UploadCloud size={18}/>上传资料</button>
    </Hero>
    {(failed||!loading&&!available||other.length>0||!!focus&&focus===selected&&!current&&!loading)&&<div className="card material-error stack">
      {failed?<p role="alert">{failed}</p>:!available?<p role="alert">私人原件存储未就绪，暂时无法上传或下载。</p>:focus&&focus===selected&&!current?<p>找不到所引用的原件。可能已经删除，试卷上的出处仍会保留。</p>:null}
      {other.map(m=><div className="bar" key={m.id}><span>{m.title} · {m.status==='deleting'?'删除待重试':'上传待核实'}</span>
        <button className="text-link" onClick={()=>{target(m);open('remove')}}>{m.status==='deleting'?'重试删除':'清理未完成上传'}</button></div>)}
      <button className="text-link" onClick={load}>刷新资料库</button></div>}
    {!reading&&!!files.length&&<div className="library-switch">
      <div className="u308-vs" role="group" aria-label="资料视图">
        <button className="u308-v" aria-label="卡片视图" aria-pressed={!list} onClick={()=>switchView(false)}><LayoutGrid size={15}/>卡片</button>
        <button className="u308-v" aria-label="列表视图" aria-pressed={list} onClick={()=>switchView(true)}><List size={16}/>列表</button>
      </div>
    </div>}
    <div className={'material-grid '+(reading?'reading-mode':list?'collection as-list':'collection')}>

      <div className="file-column">
        <section className="card files-panel">
          {reading&&<button className="text-link return-index" onClick={back}><ChevronLeft size={16}/>返回全部资料</button>}
          <div className="title-row"><h2>我的资料 <span>{filtered.length}</span></h2>
          {!reading&&<button className="text-link open-drafts" onClick={()=>open('drafts')}><Paperclip size={15}/>试题草稿 {drafts.length}</button>}<button className="text-link" disabled={!files.length||!!packing} onClick={exportAll}><FileArchive size={16}/>{packing||'导出全部'}</button></div>
          <div className="file-tools"><div className="search"><Search size={17}/><input type="search" aria-label="搜索资料" maxLength={96} placeholder="搜索正文、文件、科目或章节" value={query} onChange={e=>{search(e.target.value);select("");go(1)}}/></div>
          <div className="filter-fields"><select aria-label="按分类筛选" value={kind} onChange={e=>category(e.target.value)}><option value="">全部分类</option>{categories.map(k=><option key={k}>{k}</option>)}</select>
            <select aria-label="按科目筛选" value={subject} onChange={e=>choose(e.target.value)}><option value="">全部科目</option>{subjects.map(s=><option key={s}>{s}</option>)}</select>
            <select aria-label="按年份筛选" value={year} onChange={e=>chooseYear(e.target.value)}><option value="">全部年份</option>{years.map(y=><option key={y}>{y}</option>)}</select>
            <select aria-label="按文件格式筛选" value={format} onChange={e=>chooseFormat(e.target.value)}><option value="">全部格式</option>{['PDF','Word','图片'].map(t=><option key={t}>{t}</option>)}</select></div>
          </div>
          {!reading&&subjects.length>0&&<div className="bank-subjects" role="group" aria-label="按科目浏览资料">
            <button aria-pressed={!subject} onClick={()=>choose('')}>全部</button>
            {subjects.map(s=><button key={s} aria-pressed={s===subject} onClick={()=>choose(s)}>{s}</button>)}
          </div>}
          {pending&&<small role="status">正在搜索正文…</small>}
          <div className="file-list" ref={shelf}>{filtered.map(m=><button key={m.id} data-format={m.format} data-kind={m.kind} aria-pressed={reading?current?.id===m.id:selected===m.id} className="file-row" onClick={()=>locate(m.id,match(m.id)?.position??(m.id===current?.id?pageNo:1))}>
            <span className="u308-ph sample-cover" aria-hidden="true">
              <Icon doc={m}/>
              {!reading&&<><span className="format-mark">{m.format==='Word'?'DOCX':m.format==='图片'?'IMG':m.format}</span><span className="paper-sample"><strong>{m.kind}</strong><span>{m.title}</span><i/></span></>}
            </span>
            <span className="u308-tx"><b>{m.title}</b><small>{[m.subject,m.kind,m.year].filter(Boolean).join(' · ')}</small>{match(m.id)&&<small className="snippet">{pageName(m,match(m.id)!.position)} · {match(m.id)?.match}</small>}</span>
            {reading?<span className="file-ext">{m.format}</span>:<span className="file-foot">
              <span>{m.webSource?.name||m.chapter||m.kind}</span><span>{m.count} {m.format==='Word'?'段':m.format==='图片'?'张':'页'}</span>
              <span>预览<ChevronRight size={14}/></span></span>}
          </button>)}</div>
          {!loading&&!failed&&!filtered.length&&<div className="empty"><BookOpenText size={30}/><p>{files.length?'没有找到匹配的资料。':'还没有资料。'}</p>
            <button className="text-link" disabled={!files.length&&!available} onClick={files.length?reset:()=>open('upload')}>{files.length?'清空筛选':'添加第一份资料'}</button></div>}
          {filtered.length>0&&(query||kind||subject||year||format)&&<button className="text-link reset-match" onClick={reset}>清空筛选</button>}
        </section>
        <div className="card quota"><Storage files={all}/><small className="index-usage">文字索引 {bytes(all.reduce((n,x)=>n+x.indexBytes,0))} / {bytes(indexQuota)} · 文件 {all.length} / {maxFiles}<br/>以上为资料库设置的使用上限。</small></div>
      </div>
      {reading&&<section className="card inspector" ref={detail} tabIndex={-1} aria-label="资料详情">
        {current?<><div className="title-row viewer-title"><div className="file-caption"><Icon doc={current}/><div><h2>{current.title}</h2>
          <small>{[current.subject,current.chapter,current.year,current.kind].filter(Boolean).join(' · ')} · {bytes(current.bytes)}</small></div></div>
          <div className="tools"><button className="icon" aria-label="下载原件" title="下载原件" disabled={working||!available} onClick={()=>fetchFile(current)}><Download size={18}/></button>
            <button className="icon" aria-label="编辑资料信息" title="编辑资料信息" disabled={!!packing} onClick={()=>open('edit')}><PenLine size={17}/></button>
            <button className="icon danger" aria-label="删除资料" title="删除资料" disabled={!!packing||!available} onClick={()=>{target(current);open('remove')}}><Trash2 size={17}/></button></div>
        </div>
        {current.webSource&&<SourceLine source={current.webSource}/>}
        <div className="reading-bar"><div className="pager">
          <button className="icon" aria-label="上一页" disabled={pageNo<=1} onClick={()=>changePage(pageNo-1)}><ChevronLeft size={17}/></button>
          {current.count>1?<span>第 <input key={selectedKey} className="page-jump" type="number" min="1" max={current.count} aria-label="跳转位置" defaultValue={pageNo}
              onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{const n=Number(e.target.value);e.target.value=String(pageNo);changePage(n)}}/> {current.format==='Word'?'段':'页'} / {current.count}</span>:<span>{pageName(current,1)}</span>}
          <button className="icon" aria-label="下一页" disabled={pageNo>=current.count} onClick={()=>changePage(pageNo+1)}><ChevronRight size={17}/></button>
          <button className="icon" aria-pressed={zoom} aria-label={zoom?'缩小预览':'放大预览'} title={zoom?'缩小预览':'放大预览'} onClick={()=>expand(!zoom)}>{zoom?<Shrink size={15}/>:<Expand size={15}/>}</button>
        </div>
        <div className="tools"><button className="btn" onClick={()=>open('chat')} disabled={!ready||!!info.error}><MessageSquareText size={16}/>对话引用</button>
          <button className="btn subtle" onClick={()=>open('cite')} disabled={!ready||!!info.error}><BookMarked size={16}/>参考出题</button></div>
        </div>
        {ready&&!info.error&&(info.reviewKey||info.reviewed)&&<ScanPage key={selectedKey} doc={current} page={info} surface={surface} disabled={!!packing||working} saved={(file,info)=>{
          update(list=>list.map(m=>m.id===file.id?file:m))
          setInfo(info);notify('已保存校对文字，可按原页检索与引用。')
        }}/>}
        <div ref={surface} className={'page-box'+(zoom?' zoomed':'')}>
          {<Reader key={current.id} doc={current} page={pageNo} ready={i=>{resolved(selectedKey);setInfo(i)}}/>}
        </div>
        <div className="reading-foot">
          <small>{ready&&info.reviewed?'已校对文字关联原件，引用时请核对图表与公式。':ready&&info.reviewKey?'此页没有文字层，校对后可检索正文。':current.format==='Word'?'Word 仅预览正文，按分页符与段落长度分段。':current.format==='图片'?'图片按单张引用，原题请手动摘录。':ready&&!info.text?'本页没有文字层，请手动摘录。':'引文按 PDF 实际页序定位。'}</small>
          <button className="text-link" onClick={()=>open('drafts')}><Paperclip size={15}/>试题草稿 {drafts.length}<ChevronDown size={14}/></button>
        </div></>:<div className="empty no-selection"><PanelTopOpen size={42}/><p>选择资料后，在这里预览和引用。</p>
          <button className="text-link" onClick={()=>open('drafts')}>查看试题草稿 {drafts.length}</button></div>}
      </section>}
    </div>
    {mode==='sources'&&<Sources files={files} canImport={available&&!loading&&!failed&&!packing} close={close}
      onUpload={s=>{setSite(s);open('upload')}} onRead={id=>{close();reset();locate(id)}}/>}
    {(mode==='upload'||mode==='edit')&&<Upload close={close} total={totalBytes(all)} initial={mode==='edit'?current:undefined} site={mode==='upload'?site:undefined} existing={site?files:undefined} add={added}/>}
    {mode==='remove'&&(remove||discard)&&<Dialog title={remove?'删除这份云端资料？':'删除这份草稿？'} close={close}>
      <p>{remove?'将删除「'+remove.title+'」的私人原件、索引和 '+removeCount+' 份关联草稿，释放 '+bytes(remove.bytes)+'。已导入的试卷、历史答卷和本地文件保留。':'将永久删除《'+discard!.name+'》的这份草稿。原件和已导入的试卷保留。'}</p>
      <div className="bar right"><button className="btn" disabled={working} onClick={close}>取消</button>
        <button className="btn delete" disabled={working} onClick={removeItem}>{working?'正在删除…':'确认删除'}</button></div></Dialog>}
    {(mode==='cite'||mode==='chat')&&current&&ready&&<Citation source={current} page={info} close={close} initialChat={mode==='chat'} save={d=>{
      setDrafts([d,...drafts]);open('drafts');notify('试题草稿已保存到资料库，确认导入后才会加入题库。')
    }}/>}
    {mode==='drafts'&&<Dialog title={'试题草稿 · '+drafts.length} close={close} size="wide">
      {!drafts.length?<div className="empty">选择资料后点击“参考出题”，保存原题或改编草稿。</div>:<div className="stack">{drafts.map(d=><article className="draft soft" key={d.id}>
        <div className="title-row"><span className={'pill '+(d.type==='原题'?'green':'')}>{d.type==='原题'?'原题摘录':'AI 改编'}</span>
          <button className="text-link" onClick={()=>{close();reset();locate(d.file,d.page)}}>查看出处<ArrowUpRight size={15}/></button></div>
        <p>{d.text}</p><small>{d.location}</small>
        {d.type==='AI 改编'&&<details><summary>对照原文</summary><blockquote>{d.excerpt}</blockquote></details>}
        <div className="bar right"><button className="text-link" onClick={()=>{confirm(d);open('remove')}}>删除草稿</button>
          <button className="btn subtle" onClick={()=>create(d)}>用草稿组卷</button></div>
      </article>)}</div>}
      <div className="bar right"><button className="btn" onClick={close}>返回资料库</button></div>
    </Dialog>}
  </div></div>
}
