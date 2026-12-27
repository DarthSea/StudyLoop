// <!-- Lucian UX/UI Prompt #432 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#432 -->
import {useState,useRef,useLayoutEffect} from 'react'
import {Dialog} from './Common'
import {useApp} from '../context'
import {editFile,checkFile,storeFile} from './documents'
import {categories,bytes,quota,type Material} from './material'
import mount from './control-432.js'
import './lucian-432.css'

export function Upload({total,close,add,initial}:{total:number;close:()=>void;add:(m:Material)=>void;initial?:Material}){
  const {state}=useApp()
  const subjects=state.subjects.filter(s=>!s.archived).map(s=>s.name)
  const courses=state.chapters.map(c=>({id:c.id,name:state.subjects.find(s=>s.id===c.subjectId)?.name,chapter:c.name}))
  const [progress,report]=useState('')
  const host=useRef<HTMLDivElement>(null)
  const [file,load]=useState<File|null>(null),[error,warn]=useState(''),[busy,check]=useState(false)
  const [title,name]=useState(initial?.title||''),[subject,choose]=useState(initial?.subject??subjects[0]??'')
  const [year,setYear]=useState(initial?.year??String(new Date().getFullYear())),[chapter,setChapter]=useState(initial?.chapter??'')
  const [kind,setKind]=useState(initial?.kind||categories[0])
  useLayoutEffect(()=>{
    if(initial)return
    let token=0
    const clear=mount(host.current!,(f:File)=>{
      const id=++token
      load(null);warn('');check(true)
      checkFile(f).then(()=>{
        if(id!==token)return
        if(total+f.size>quota){warn('超过资料库 128 MB 上限。可先导出资料，再移除不需要的文件。');return}
        load(f);name(f.name.replace(/\.[^.]+$/,'').slice(0,120))
      }).catch(e=>{if(id===token)warn(e.message)}).finally(()=>{if(id===token)check(false)})
      return !!f.size&&f.size<=10*1024*1024&&total+f.size<=quota&&/\.(pdf|docx|png|jpe?g|webp)$/i.test(f.name)
    })
    return ()=>{token++;clear()}
  },[])
  const ok=!!(file||initial)&&!!title.trim()&&!!subject.trim()&&!busy&&!progress
  async function save(){
    if(!ok)return
    const meta={title:title.trim(),kind,subject:subject.trim(),year,chapter:chapter.trim()}
    warn('');report('正在保存…')
    try{
      add(initial?await editFile(initial,meta):await storeFile(file!,meta,report))
    }catch(err){warn(err instanceof Error?err.message:'无法保存，请检查网络后重试。');report('')}
  }
  return <Dialog title={initial?'编辑资料信息':'上传资料'} close={()=>{if(!progress)close()}}>
    <form className="stack" onSubmit={e=>{e.preventDefault();void save()}}>
      <fieldset disabled={!!progress} className="upload-fields stack">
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
      </fieldset>
      {progress&&<p role="status">{progress}</p>}
      <div className="bar right"><button type="button" disabled={!!progress} className="btn" onClick={close}>取消</button><button className="btn primary" disabled={!ok}>{initial?'保存资料信息':'添加到资料库'}</button></div>
    </form>
  </Dialog>
}
