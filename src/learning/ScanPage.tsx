import {useRef,useState,type RefObject} from 'react'
import {CheckCircle2,Download,FileScan,Languages,ScanText,Sparkles,Upload,ZoomIn,ZoomOut} from 'lucide-react'
import {z} from 'zod'
import {account} from '../storage'
import {RadioChoice,TickMark} from '../design/Choices'
import {Dialog} from './Common'
import {service} from './client'
import {indexedPage,material,pageName,scanMethod,segment,type ScanMethod,type Material,type PageInfo} from './material'
import {scanKit,readScan} from './scanKit'
import {AiSetup} from '../settings'
import {recognizeScanPageWithAi,useAiConfig} from '../ai'
import './scan.css'

type Language=Exclude<ScanMethod,'manual'>
type LocalResult={text?:string;language?:string;error?:string}
declare global {interface Window {studyLoopLocalScan?:(png:string,lang:Language)=>Promise<LocalResult>}}
type Surface=RefObject<HTMLDivElement|null>
const langNames={'zh-Hans-CN':'简体中文','en-US':'英语'}
const draft=z.object({text:segment,method:scanMethod}).strict()
const storagePrefix=(doc:Material)=>'studyloop:scan:1:'+account+':'+doc.id+':'+doc.digest+':'
function loadDraft(key:string):z.infer<typeof draft>{
  try{return draft.parse(JSON.parse(sessionStorage.getItem(key)??'null'))}
  catch{return {text:'',method:'manual'}}
}
export function clearScanDrafts(doc:Material){
  try{
    const prefix=storagePrefix(doc)
    for(const key of Object.keys(sessionStorage))if(key.startsWith(prefix))sessionStorage.removeItem(key)
  }catch{/* Temporary browser storage can be disabled. */}
}

// Copy only the visible page. Never send a file path, PDF or unrelated page to the engine.
async function pageImage(surface:Surface){
  const src=surface.current?.querySelector<HTMLCanvasElement|HTMLImageElement>('.reader.loaded > :is(canvas,img)')
  if(!src)throw Error('请等原件显示完成，再打开扫描校对。')
  if(src instanceof HTMLImageElement)await src.decode()
  const [w,h]=src instanceof HTMLImageElement?[src.naturalWidth,src.naturalHeight]:[src.width,src.height]
  if(!w||!h||!src.isConnected)throw Error('当前页已切换，请重新打开。')
  const ratio=Math.min(1,2800/Math.max(w,h),Math.sqrt(4000000/(w*h)))
  const copy=document.createElement('canvas')
  copy.width=Math.max(1,Math.floor(w*ratio));copy.height=Math.max(1,Math.floor(h*ratio))
  const ctx=copy.getContext('2d')
  if(!ctx)throw Error('本机无法读取当前图像。')
  ctx.fillStyle='white';ctx.fillRect(0,0,copy.width,copy.height)
  ctx.drawImage(src,0,0,copy.width,copy.height)
  const png=copy.toDataURL('image/png')
  if(!png.startsWith('data:image/png;base64,'))throw Error('无法生成本页预览。')
  return png
}

export function ScanPage({doc,page,surface,disabled,saved}:{
  doc:Material;page:PageInfo;surface:Surface;disabled:boolean;saved:(file:Material,page:PageInfo)=>void
}){
  const key=storagePrefix(doc)+page.number
  const picker=useRef<HTMLInputElement>(null)
  const [current,set]=useState(()=>loadDraft(key))
  const [png,show]=useState(''),[larger,zoom]=useState(false)
  const [lang,language]=useState<Language>(current.method==='manual'?'zh-Hans-CN':current.method)
  const ai=useAiConfig()
  const [error,warn]=useState(''),[busy,work]=useState<''|'open'|'scan'|'ai'|'save'>('')
  const [consent,approve]=useState(false),[temporary,memoryOnly]=useState(false)
  const reviewed=!!page.reviewed,hasDraft=!!current.text.trim()
  const state=reviewed?'已校对 · 可检索':hasDraft?'需复核':'未识别'
  const name=pageName(doc,page.number)
  function change(text:string,method:ScanMethod){
    const value={text,method:text.trim()?method:'manual' as const}
    set(value);approve(false);warn('')
    try{
      if(text)sessionStorage.setItem(key,JSON.stringify(value))
      else sessionStorage.removeItem(key)
      memoryOnly(false)
    }catch{memoryOnly(true)}
  }
  async function open(){
    work('open');warn('');approve(false);zoom(false)
    try{show(await pageImage(surface))}
    catch(e){warn(e instanceof Error?e.message:'请重新打开原件。')}
    finally{work('')}
  }
  async function recognize(){
    if(busy||!window.studyLoopLocalScan||reviewed||hasDraft)return
    work('scan');warn('');approve(false)
    try{
      const r=await window.studyLoopLocalScan(png,lang)
      if(r.error==='language')throw Error('本机缺少所选语言，换一种语言或手工录入。')
      if(r.error==='empty')throw Error('没有识别到文字，可换一种语言或手工录入。')
      if(r.error==='length')throw Error('本页识别文字超长，请手工摘录。')
      if(r.language!==lang||!r.text?.trim()||r.text.length>40000)throw Error('本机识别暂不可用。可重试或手工录入。')
      change(r.text,lang)
    }catch(e){warn(e instanceof Error?e.message:'识别失败，可改为手工录入。')}
    finally{work('')}
  }
  function getKit(){
    if(busy||reviewed||hasDraft)return
    warn('')
    try{scanKit(png,doc.digest,page.number,lang)}
    catch(e){warn(e instanceof Error?e.message:'本页识别包生成失败，可手工录入。')}
  }
  async function recognizeAi(){
    if(!ai.hasKey||busy||reviewed||hasDraft)return
    work('ai');warn('');approve(false)
    try{
      const text=await recognizeScanPageWithAi(png,langNames[lang])
      change(text,lang)
    }catch(e){warn(e instanceof Error?e.message:'AI 视觉识图未完成，可使用离线识别包或手工录入。')}
    finally{work('')}
  }
  async function importDraft(file:File){
    if(busy||reviewed||hasDraft)return
    work('scan');warn('');approve(false)
    try{
      const r=await readScan(file,doc.digest,page.number)
      language(r.language);change(r.text,r.language)
    }catch(e){warn(e instanceof Error?e.message:'请导入本页的识别稿。')}
    finally{work('')}
  }
  async function confirm(){
    if(!consent||busy||!hasDraft||reviewed||!page.reviewKey)return
    work('save');warn('')
    try{
      const r=await service('materials','confirmScan',{id:doc.id,position:page.number,revision:doc.revision,
        reviewKey:page.reviewKey,method:current.method,text:current.text.trim(),confirmed:true},
        z.object({file:material,page:indexedPage}))
      if(r.file.id!==doc.id||r.page.position!==page.number||!r.page.reviewed)throw Error('回执与当前页不符，请刷新后核对。')
      change('','manual');show('')
      saved(r.file,{number:r.page.position,count:r.file.count,text:r.page.text,reviewed:r.page.reviewed})
    }catch(e){warn(e instanceof Error?e.message:'校对未保存，请稍后重试。')}
    finally{work('')}
  }
  const method=page.reviewed??current.method
  return <>
    <div className="scan-entry">
      {reviewed?<CheckCircle2 size={17}/>:<ScanText size={17}/>}
      <span>{name} · {state}</span>
      <button className="text-link" disabled={!!busy||disabled} onClick={()=>void open()}>{reviewed?'查看校对文字':hasDraft?'继续校对':'扫描识别'}</button>
      {error&&!png&&<small role="alert" className="error">{error}</small>}
    </div>
    {png&&<Dialog title={reviewed?'校对文字与原件':'扫描识别与校对'} close={()=>{if(!busy){show('');warn('')}}} size="wide scan-dialog">
      <div className="proof-layout scan-layout">
        <div className="scan-paper">
          <header className="title-row"><strong><FileScan size={17}/>{doc.title} · {name}</strong>
            <button className="text-link" aria-pressed={larger} onClick={()=>zoom(!larger)}>{larger?<><ZoomOut size={16}/>显示全页</>:<><ZoomIn size={16}/>放大原件</>}</button>
          </header>
          <div className={larger?'magnified':''}><img src={png} alt={'原件 · '+name}/></div>
          <small>原件保持不变。请对照图片检查文字、数字与公式。</small>
        </div>
        <div className="stack scan-edit">
          <div className="title-row">
            <strong><Languages size={17}/>{reviewed?'已确认正文':'页面识别与手工录入'}</strong>
            <span className="pill" role="status">{busy==='scan'?'正在处理本地识别…':busy==='ai'?'正在用视觉模型识别…':state}</span>
          </div>
          {!reviewed&&!hasDraft&&<div className="bar scan-actions">
            <div className="ux" role="radiogroup" aria-label="识别语言">
              {(['zh-Hans-CN','en-US'] as const).map(code=><RadioChoice key={code} name="scan-language" checked={lang===code}
                change={active=>{if(!busy&&active)language(code)}}>{langNames[code]}</RadioChoice>)}
            </div>
            {!busy&&<AiSetup />}<button className={ai.hasKey?'btn primary':'btn subtle'} disabled={!ai.hasKey || !!busy} onClick={()=>void recognizeAi()}><Sparkles size={16}/>{busy==='ai'?'识别中…':'AI 视觉识图'}</button>
            <small>AI 视觉识图将当前页图片发送至 {ai.config.vlmModel}，生成待校对草稿。</small>
            {window.studyLoopLocalScan
              ?<button className="btn subtle" disabled={!!busy} onClick={()=>void recognize()}><ScanText size={16}/>识别本页</button>
              :<>
                <button className="btn subtle" disabled={!!busy} onClick={getKit}><Download size={16}/>下载本页识别包</button>
                <small>离线识别请解压识别包，双击 Start-OCR.cmd 后导入 result.json。</small>
                <input ref={picker} type="file" accept=".json" hidden aria-label="选择本页识别稿" onChange={e=>{
                  const file=e.target.files?.[0];e.target.value=''
                  if(file)void importDraft(file)
                }}/>
                <button className="text-link" disabled={!!busy} onClick={()=>picker.current?.click()}><Upload size={15}/>导入识别稿</button>
              </>}
          </div>}
          <label className="field">
            <span>{reviewed?'正文':'校对草稿'}{(reviewed||hasDraft)&&' · '+(method==='manual'?'手工录入':langNames[method])}</span>
            <textarea aria-label={reviewed?'校对正文':'校对草稿'} spellCheck={false} autoComplete="off" rows={10} maxLength={40000}
              placeholder={window.studyLoopLocalScan?'点击「识别本页」，或直接对照左侧原件输入文字。':'也可直接输入或粘贴文字。若 Windows 缺少对应的 OCR 语言或禁止运行脚本，请使用手工录入。'} readOnly={reviewed||!!busy}
              value={reviewed?page.text:current.text} onChange={e=>change(e.target.value,current.method)}/>
          </label>
          {reviewed?<small>已按原始位置保存，可在资料库检索或在对话中按页引用。</small>:<>
            <small className="scan-note">{temporary?'无法使用浏览器存储，切页前请先复制草稿。':'网页草稿仅存当前标签页，确认前不会进入检索或对话。'}{hasDraft&&method!=='manual'?' 请逐行核对，清空草稿可重新识别。':''}</small>
            {hasDraft&&<TickMark checked={consent} change={v=>{if(!busy)approve(v)}}>我已对照{name}原件核实文字</TickMark>}
          </>}
          {error&&<small className="error" role="alert">{error}</small>}
          <div className="bar right">
            <button className="btn" disabled={!!busy} onClick={()=>{show('');warn('')}}>{reviewed?'返回原件':hasDraft&&!temporary?'保留草稿并关闭':'关闭'}</button>
            {!reviewed&&<button className="btn primary" disabled={!hasDraft||!consent||!!busy} onClick={()=>void confirm()}>{busy==='save'?'保存中…':'确认并加入索引'}</button>}
          </div>
        </div>
      </div>
    </Dialog>}
  </>
}
