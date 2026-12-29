import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,BookOpen,Bookmark,Cloud,Copy,FileKey2,FileText,FolderOpen,Globe2,Magnet,PenLine,Plus,Search,Trash2} from 'lucide-react'
import {z} from 'zod'
import {useApp} from '../context'
import {account} from '../storage'
import {ArchiveSwitch,RadioChoice,TickMark} from '../design/Choices'
import {Dialog,copyText} from './Common'
import {torrentMarker} from './torrentMarker'
import type {Material} from './material'
import {sourceSite,storedSite,webInputIssue,sourceLabels,identity,searchLink,type SourceKind,type SourceSite} from './webSource'
import './sources.css'

type Saved=NonNullable<Material['webSource']>
const key=()=> 'studyloop:sources:1:'+account
const validSites=z.array(storedSite).max(40)
function readSites():{sites:SourceSite[],issue?:string}{
  try{
    if(!account)throw Error()
    return {sites:validSites.parse(JSON.parse(localStorage.getItem(key())??'[]'))}
  }catch{return {sites:[],issue:'无法安全读取此账号的本机收藏，已停止写入。请检查浏览器存储和登录状态。'}}
}
const external={target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'} as const
const kinds=Object.keys(sourceLabels) as SourceKind[]
const icons={web:Globe2,drive:Cloud,magnet:Magnet,torrent:FileKey2}
const instructions={
  web:['收藏常用的学习网站','按账号保存在此浏览器。收藏不会下载文件，也不会建立 AI 索引。'],
  drive:['保存网盘分享页','链接只保存在此浏览器。点开分享页后自行取得文件，再回到这里手动导入。'],
  magnet:['保存磁力标识','只在此浏览器保存，可手动复制。不会启动外部工具、连接网络或下载文件。'],
  torrent:['为种子生成本机标识','只保留 SHA-256 摘要。文件名、种子原件和 Tracker 均不保存、不上传。']
}
function blank(kind:SourceKind='web',name=''):SourceSite{
  const fields={id:crypto.randomUUID(),name,disabled:false}
  switch(kind){
    case 'web':return {...fields,kind,url:'',search:'',note:''}
    case 'drive':return {...fields,kind,url:''}
    case 'magnet':return {...fields,kind,magnet:''}
    case 'torrent':return {...fields,kind,sha256:''}
  }
}
function descriptor(item:SourceSite){
  switch(item.kind){
    case 'web':return new URL(item.url).hostname
    case 'drive':return '网盘 · '+new URL(item.url).hostname
    case 'magnet':return '磁力 · BTIH '+item.magnet.slice(-40,-32)+'…'+item.magnet.slice(-6)
    case 'torrent':return '种子 · SHA-256 '+item.sha256.slice(0,8)+'…'+item.sha256.slice(-6)
  }
}

export function SourceLine({source}:{source:Saved}){
  const saved=readSites().sites.find(s=>s.id===source.id)
  const Symbol=icons['kind' in source?source.kind:'web']
  const restricted='url' in source&&webInputIssue(source)
  return <div className="origin-line">
    <div><Symbol size={15}/>{saved?.disabled?<strong>{source.name} · 已标记失效</strong>:
      restricted?<strong>{source.name} · 已保留原出处</strong>:
      'kind' in source?<strong>{sourceLabels[source.kind]} · {source.name}{!saved?' · 本机无此入口':''}</strong>:
      <a {...external} href={source.url} title={source.url}>{source.name} · {new URL(source.url).hostname}<ArrowUpRight size={14}/></a>}
      <span>{source.textPages?'已入库 · AI 可检索正文':'已入库 · 无文字索引'}</span>
    </div>
    {'note' in source&&source.note&&<p>{source.note}</p>}
  </div>
}

function Editor({draft,editing,update,cancel,save,error,warn}:{
  draft:SourceSite;editing:boolean;update:(s:SourceSite)=>void;cancel:()=>void;save:()=>void;error:string;warn:(s:string)=>void
}){
  const [consent,confirm]=useState(false)
  const [busy,checking]=useState(false)
  const version=useRef(0)
  useEffect(()=>()=>{version.current++},[])
  function change(next:SourceSite){
    version.current++
    confirm(false);checking(false);warn('');update(next)
  }
  async function pick(file?:File){
    if(!file||draft.kind!=='torrent')return
    change({...draft,sha256:''})
    const request=version.current
    checking(true)
    try{
      const sha256=await torrentMarker(file)
      if(version.current===request)update({...draft,sha256})
    }catch(e){
      if(version.current===request)warn(e instanceof Error?e.message:'无法在本机读取文件。')
    }finally{if(version.current===request)checking(false)}
  }
  const externalType=draft.kind!=='web'
  const Symbol=icons[draft.kind]
  const ready=!!draft.name.trim()&&!busy&&(!externalType||editing||consent)&&
    ('url' in draft?!!draft.url.trim():draft.kind==='magnet'?!!draft.magnet.trim():!!draft.sha256)
  return <form className="stack" autoComplete="off" onSubmit={e=>{e.preventDefault();if(ready)save()}}>
    {!editing&&<div className="ux source-kinds" role="radiogroup" aria-label="来源类型">
      {kinds.map(kind=><RadioChoice key={kind} name="source-kind" checked={draft.kind===kind}
        change={active=>{if(active&&kind!==draft.kind)change(blank(kind,draft.name))}}>{sourceLabels[kind]}</RadioChoice>)}
    </div>}
    <div className="source-blurb"><span className="source-symbol"><Symbol size={19}/></span>
      <div><strong>{instructions[draft.kind][0]}</strong><small>{instructions[draft.kind][1]}</small></div></div>
    <label className="field">来源名称<input required maxLength={60} spellCheck={false} disabled={busy} value={draft.name}
      placeholder={externalType?'简短名称，请勿填写口令或链接':'例如，课程资料站'} onChange={e=>change({...draft,name:e.target.value})}/></label>
    {draft.kind==='web'?<>
      <label className="field">原站网址<input required spellCheck={false} maxLength={1200} value={draft.url} placeholder="https://courses.example.org" onChange={e=>change({...draft,url:e.target.value})}/></label>
      <label className="field">搜索模板（选填）<input spellCheck={false} maxLength={1200} value={draft.search}
        placeholder={'https://courses.example.org/search?q={query}'} onChange={e=>change({...draft,search:e.target.value})}/>
        <small>用 <code>{'{query}'}</code> 代替搜索词。只允许同一域名，不要粘贴登录或临时下载链接。</small></label>
      <label className="field">备注（选填）<input maxLength={240} value={draft.note} placeholder="适用课程、使用许可或版本说明" onChange={e=>change({...draft,note:e.target.value})}/></label>
    </>:editing?<small>{descriptor(draft)} · 更换入口请另行添加，以保留原文件的出处。</small>:
    draft.kind==='drive'?<label className="field">网盘分享页
      <input aria-label="网盘分享页" required spellCheck={false} value={draft.url} placeholder="https://files.example.org/s/book-01" onChange={e=>change({...draft,url:e.target.value})}/>
      <small>只收录常见 HTTPS 分享路径。请去掉问号后的参数、口令、签名和片段。</small>
    </label>:draft.kind==='magnet'?<label className="field">磁力链接
      <textarea aria-label="磁力链接" required rows={2} spellCheck={false} value={draft.magnet} placeholder="magnet:?xt=urn:btih:…" onChange={e=>change({...draft,magnet:e.target.value})}/>
      <small>仅支持 40 位十六进制 BTIH。不要附加 Tracker、文件名或其他参数。</small>
    </label>:<div className="source-marker">
      <label className="btn"><FileKey2 size={16}/>{busy?'正在本机读取…':draft.sha256?'重新选择':'选择种子文件'}
        <input type="file" aria-label="选择种子文件" accept=".torrent" onChange={e=>{
          const file=e.currentTarget.files?.[0];e.currentTarget.value='';void pick(file)
        }}/>
      </label>
      <small role="status">{draft.sha256?descriptor(draft)+' · 已在本机生成':'仅 .torrent，最大 2 MB。只检查文件结构，不验证内容或可用性。'}</small>
    </div>}
    {editing?<ArchiveSwitch checked={draft.disabled} change={disabled=>change({...draft,disabled})}>标记为失效</ArchiveSwitch>:
      externalType&&<TickMark checked={consent} change={confirm}>我有权使用此资料，确认只在本机登记入口</TickMark>}
    {error&&<small role="alert" className="error">{error}</small>}
    <div className="bar right"><button type="button" className="btn" onClick={cancel}>取消</button>
      <button className="btn primary" disabled={!ready}>保存来源</button></div>
  </form>
}

function Card({item,files,edit,remove,onUpload,onRead,canImport}:{
  item:SourceSite;files:Material[];edit:()=>void;remove:()=>void;onUpload:()=>void;onRead:(id:string)=>void;canImport:boolean
}){
  const {toast}=useApp()
  const Symbol=icons[item.kind]
  const [word,type]=useState('')
  async function copy(){
    if(item.disabled||(item.kind!=='magnet'&&item.kind!=='torrent'))return
    const done=await copyText(item.kind==='magnet'?item.magnet:item.sha256)
    toast(done?(item.kind==='magnet'?'磁力链接已复制':'种子摘要已复制'):'无法复制，请检查浏览器剪贴板权限。')
  }
  const issue=item.kind==='web'?webInputIssue(item):''
  let href='',error=''
  try{href=searchLink(item,word)}catch(e){error=(e as Error).message}
  return <article className="source-card">
    <div className="bar">
      <span className="source-symbol"><Symbol size={20}/></span>
      <div className="source-caption"><strong>{item.name}</strong><small>{descriptor(item)}</small></div>
      <button className="icon" aria-label={'编辑来源 '+item.name} onClick={edit}><PenLine size={16}/></button>
      <button className="icon danger" aria-label={'移除来源 '+item.name} onClick={remove}><Trash2 size={16}/></button>
    </div>
    {item.kind==='web'&&item.note&&<p className="source-note">{item.note}</p>}
    {issue||item.disabled?<p role="status" className="source-off">{issue||'已标记失效。核实后可编辑来源，恢复使用。'}</p>:
      <>
        {item.kind==='web'&&item.search&&<div className="source-query">
          <Search size={16}/><input aria-label={'搜索 '+item.name} placeholder="输入关键词，在原站搜索" maxLength={100} value={word} onChange={e=>type(e.target.value)}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&href)e.currentTarget.parentElement?.querySelector('a')?.click()}}/>
          {href?<a {...external} href={href}>去搜索<ArrowUpRight size={14}/></a>:<span>去搜索</span>}
        </div>}
        {error&&<small role="alert" className="error">{error}</small>}
        <div className="bar source-actions">
          {'url' in item?<a className="btn" {...external} href={item.url}>{item.kind==='web'?'打开原站':'打开分享页'}<ArrowUpRight size={15}/></a>:
            <button className="btn" onClick={()=>void copy()}><Copy size={15}/>{item.kind==='magnet'?'复制磁力链接':'复制摘要'}</button>}
          <button className="btn subtle" disabled={!canImport} onClick={onUpload}><FolderOpen size={16}/>导入本地文件</button>
        </div>
      </>}
    <div className="source-items">
      {!files.length?<small><Bookmark size={13}/>{item.kind==='web'?'仅收藏链接':'仅本机登记'} · 未入库，AI 无法检索</small>:
        files.map(f=><button key={f.id} onClick={()=>onRead(f.id)}><FileText size={14}/><strong>{f.title}</strong>
          <span>{f.webSource?.textPages?'已入库 · AI 可检索正文':'已入库 · 无文字索引'}</span></button>)}
    </div>
  </article>
}

export function Sources({files,canImport,close,onUpload,onRead}:{
  files:Material[];canImport:boolean;close:()=>void;onUpload:(site:SourceSite)=>void;onRead:(id:string)=>void
}){
  const {toast}=useApp()
  const [saved,setSaved]=useState(readSites)
  const {sites,issue}=saved
  const [draft,set]=useState<SourceSite|undefined>(()=>!issue&&!sites.length?blank():undefined)
  const [removing,ask]=useState<SourceSite>()
  const [error,warn]=useState('')
  const edit=(s?:SourceSite)=>{set(s);warn('');ask(undefined)}
  function write(next:SourceSite[],message:string){
    try{
      const before=readSites()
      if(issue||before.issue||JSON.stringify(before.sites)!==JSON.stringify(sites)){
        warn('收藏已在其他页面更改，请关闭弹窗后重新打开。');return
      }
      localStorage.setItem(key(),JSON.stringify(validSites.parse(next)))
      setSaved({sites:next});edit();toast(message)
    }catch{warn('本机保存失败。请确认浏览器允许存储，且来源未超过 40 个。')}
  }
  function save(){
    const checked=sourceSite.safeParse(draft)
    if(!checked.success){warn(checked.error.issues[0]?.message||'请检查来源信息。');return}
    const next=checked.data
    if(sites.some(s=>s.id!==next.id&&identity(s)===identity(next))){warn('这个入口已经登记，可直接使用已有来源。');return}
    write([next,...sites.filter(s=>s.id!==next.id)],'已保存来源「'+next.name+'」')
  }
  const editing=sites.some(s=>s.id===draft?.id)
  return <Dialog title={draft?(editing?'编辑资料来源':'添加资料来源'):'资料来源'} close={close} size="wide">
    <div className="source-space stack">
      {issue?<p className="error" role="alert">{issue}</p>:draft?
        <Editor draft={draft} editing={editing} save={save} update={set} cancel={()=>sites.length?edit():close()} error={error} warn={warn}/>:removing?<div className="stack">
          <strong>移除「{removing.name}」的本机收藏？</strong>
          <p>已入库的文件、原始出处和备注都会保留。</p>
          {error&&<small role="alert" className="error">{error}</small>}
          <div className="bar right"><button className="btn" onClick={()=>edit()}>取消</button>
            <button className="btn delete" onClick={()=>write(sites.filter(s=>s.id!==removing.id),'已移除本机收藏')}>确认移除</button></div>
        </div>:<>
          <div className="bar source-summary"><div><strong>本机收藏 · {sites.length}</strong><small>在外部合法取得资料后，选择下方对应入口导入本地文件。</small></div>
            <button className="btn primary" onClick={()=>edit(blank())}><Plus size={16}/>添加来源</button></div>
          {!canImport&&<small>文件导入暂不可用，请检查资料库状态。</small>}
          {sites.map(s=><Card key={s.id} item={s} files={files.filter(f=>f.webSource?.id===s.id)}
            edit={()=>edit(s)} remove={()=>ask(s)} onUpload={()=>onUpload(s)} onRead={onRead} canImport={canImport}/>)}
          <small className="source-hint"><BookOpen size={15}/>只在点击后打开网站或复制标识。搜索词会交给原站。失效入口可在编辑中停用。</small>
        </>}
    </div>
  </Dialog>
}
