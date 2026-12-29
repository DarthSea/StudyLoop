// <!-- Lucian UX/UI Prompt #432 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#432 -->
import {useState,useRef,useLayoutEffect} from 'react'
import {TickMark} from '../design/Choices'
import {fileReference,sourceLabels,type SourceSite} from './webSource'
import {Dialog} from './Common'
import {useApp} from '../context'
import {editFile,checkFile,storeFile} from './documents'
import {categories,bytes,quota,digest,type Material} from './material'
import mount from './control-432.js'
import './lucian-432.css'

export function Upload({total,close,add,initial,site,existing}:{existing?:Material[];site?:SourceSite;total:number;close:()=>void;add:(m:Material)=>void;initial?:Material}){
  const {state}=useApp()
  const subjects=state.subjects.filter(s=>!s.archived).map(s=>s.name)
  const courses=state.chapters.map(c=>({id:c.id,name:state.subjects.find(s=>s.id===c.subjectId)?.name,chapter:c.name}))
  const [progress,report]=useState('')
  const host=useRef<HTMLDivElement>(null)
  const [file,load]=useState<File|null>(null),[error,warn]=useState(''),[busy,check]=useState(false)
  const [title,name]=useState(initial?.title||''),[subject,choose]=useState(initial?.subject??subjects[0]??'')
  const [year,setYear]=useState(initial?.year??String(new Date().getFullYear())),[chapter,setChapter]=useState(initial?.chapter??'')
  const [kind,setKind]=useState<Material['kind']>(initial?.kind||categories[0])
  const [pageUrl,setPageUrl]=useState(site?.kind==='web'?site.url:'')
  const [remark,setRemark]=useState(site?.kind==='web'?site.note:'')
  const [sourceConfirmed,setSourceConfirmed]=useState(false)
  useLayoutEffect(()=>{
    if(initial)return
    let token=0
    const clear=mount(host.current!,(f:File)=>{
      const id=++token
      load(null);warn('');check(true);setSourceConfirmed(false)
      checkFile(f).then(()=>{
        if(id!==token)return
        if(total+f.size>quota){warn('超过资料库 128 MB 上限。可先导出资料，再移除不需要的文件。');return}
        load(f);name(f.name.replace(/\.[^.]+$/,'').slice(0,120))
      }).catch(e=>{if(id===token)warn(e.message)}).finally(()=>{if(id===token)check(false)})
      return !!f.size&&f.size<=10*1024*1024&&total+f.size<=quota&&/\.(pdf|docx|png|jpe?g|webp)$/i.test(f.name)
    })
    return ()=>{token++;clear()}
  },[])
  const ok=!!(file||initial)&&!!title.trim()&&!!subject.trim()&&!busy&&!progress&&(!site||sourceConfirmed)
  async function save(){
    if(!ok)return
    let webSource
    if(site){
      try{webSource=fileReference(site,pageUrl,remark)}
      catch(e){warn(e instanceof Error&&!('issues' in e)?e.message:'请核对同站公开网址和备注，去掉登录信息、签名和令牌。');return}
    }
    const meta={...(webSource?{webSource}:{}),title:title.trim(),kind,subject:subject.trim(),year,chapter:chapter.trim()}
    warn('');report('正在保存…')
    try{
      if(site&&file&&existing?.some(m=>m.bytes===file.size)){
        const hash=await digest(new Uint8Array(await file.arrayBuffer()))
        const known=existing.find(m=>m.digest===hash)
        if(known)throw Error('相同原件已入库为「'+known.title+'」，原有出处已保留。')
      }
      add(initial?await editFile(initial,meta):await storeFile(file!,meta,report))
    }catch(err){warn(err instanceof Error?err.message:'无法保存，请检查网络后重试。');report('')}
  }
  return <Dialog size={site?'source-upload':''} title={site?'从本地导入资料':initial?'编辑资料信息':'上传资料'} close={()=>{if(!progress)close()}}>
    <form className="stack" onSubmit={e=>{e.preventDefault();void save()}}>
      <fieldset disabled={!!progress} className="upload-fields stack">
      {site&&site.kind!=='web'&&<div className="source-attach">
        <strong>{sourceLabels[site.kind]} · {site.name}</strong>
        <small>请选择已在外部合法取得的文档或图片。出处只保存名称、类型和编号，分享链接、磁力链接和种子摘要留在本机。</small>
      </div>}
      {site?.kind==='web'&&<div className="source-attach">
        <strong>{site.name} · {new URL(site.url).hostname}</strong>
        <label className="field">资料页网址<input maxLength={1200} autoComplete="off" value={pageUrl} onChange={e=>{setPageUrl(e.target.value);setSourceConfirmed(false);warn('')}}/></label>
        <label className="field">出处备注<input maxLength={240} value={remark} onChange={e=>{setRemark(e.target.value);warn('')}}/></label>
        <small>请填同站公开资料页，无需下载链接。网址与备注会随文件保存至私人资料库。</small>
      </div>}
      {!initial&&<><div className="ux u432" ref={host}/><small>支持 PDF、Word（.docx）、PNG、JPEG 和 WebP。确认后存入你的私人资料库。剩余 {bytes(quota-total)}。</small></>}
      {error&&<p className="error" role="alert">{error}</p>}
      {file&&<strong className="filename">{file.name} · {bytes(file.size)}</strong>}
      <label className="field">资料名称<input maxLength={120} value={title} placeholder="选择文件后自动填写" onChange={e=>name(e.target.value)} required/></label>
      <div className="field-pair">
        <label className="field">分类<select value={kind} onChange={e=>setKind(e.target.value as Material['kind'])}>{categories.map(k=><option key={k}>{k}</option>)}</select></label>
        <label className="field">年份<input type="number" placeholder="可选" min="1900" max="2100" value={year} onChange={e=>setYear(e.target.value)}/></label>
      </div>
      <div className="field-pair">
        <label className="field">科目<input aria-label="科目" list="courses" required maxLength={50} value={subject} onChange={e=>{
          const s=e.target.value;choose(s);setChapter('')
        }}/><datalist id="courses">{subjects.map(s=><option key={s}>{s}</option>)}</datalist></label>
        <label className="field">章节<input aria-label="章节" list="chapters" maxLength={60} placeholder="可选" value={chapter} onChange={e=>setChapter(e.target.value)}/>
          <datalist id="chapters">{courses.filter(c=>c.name===subject).map(c=><option key={c.id}>{c.chapter}</option>)}</datalist></label>
      </div>
      {site&&<TickMark checked={sourceConfirmed} change={setSourceConfirmed}>我已核实文件出处，并有权保存此文件</TickMark>}
      </fieldset>
      {progress&&<p role="status">{progress}</p>}
      <div className="bar right"><button type="button" disabled={!!progress} className="btn" onClick={close}>取消</button><button className="btn primary" disabled={!ok}>{initial?'保存资料信息':'添加到资料库'}</button></div>
    </form>
  </Dialog>
}
