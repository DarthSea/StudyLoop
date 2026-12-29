import {useState,useEffect,useRef} from 'react'
import type {PDFDocumentProxy,RenderTask} from 'pdfjs-dist'
import {original,pdfReader} from './documents'
import {service} from './client'
import {readingPage,type Material,type PageInfo} from './material'

type View={image?:string;pdf?:PDFDocumentProxy;error?:string}
export function Reader({doc,page,ready}:{doc:Material;page:number;ready:(i:PageInfo)=>void}){
  const canvas=useRef<HTMLCanvasElement>(null),[view,show]=useState<View|null>(null),[info,display]=useState<PageInfo|null>(null)
  const notify=useRef(ready);notify.current=ready
  useEffect(()=>{
    let active=true,url='',loading:Awaited<ReturnType<typeof pdfReader>>|undefined
    async function open(){
      if(doc.format==='Word'){show({});return}
      const file=await original(doc)
      if(!active)return
      if(doc.format==='图片'){url=URL.createObjectURL(file);show({image:url});return}
      loading=await pdfReader(await file.arrayBuffer())
      if(!active){await loading.destroy();return}
      const pdf=await loading.promise
      if(active)show({pdf})
    }
    void open().catch(e=>{if(active)show({error:e.message||'预览加载失败，请下载原件查看。'})})
    return ()=>{active=false;if(url)URL.revokeObjectURL(url);loading?.destroy().catch(()=>{})}
  },[doc.id])
  useEffect(()=>{
    if(!view)return
    let active=true,drawing:RenderTask|undefined
    function finish(text:string,error?:string,scan?:Pick<PageInfo,'reviewKey'|'reviewed'>){
      if(!active)return
      const p={text,error,count:doc.count,number:page,...scan}
      display(p);notify.current(p)
    }
    display(null)
    async function render(){
      if(view?.error)return finish('',view.error)
      const p=await service('materials','page',{id:doc.id,position:page},readingPage)
      if(!active)return
      if(p.position!==page)throw Error('原件页码不一致。')
      if(view?.pdf){
        const sheet=await view.pdf.getPage(page)
        if(!active)return
        const base=sheet.getViewport({scale:1})
        const viewport=sheet.getViewport({scale:Math.min(1650/base.width,2320/base.height)})
        const el=canvas.current!
        el.width=Math.ceil(viewport.width);el.height=Math.ceil(viewport.height)
        drawing=sheet.render({canvas:el,viewport,background:'#ffffff'})
        await drawing.promise
        // Never offer a write over a native text layer, even for a stale or incomplete index.
        // If inspection fails the original canvas must remain readable.
        if(p.reviewKey){
          try{
            if(view.pdf.numPages!==doc.count||(await sheet.getTextContent()).items.some(i=>'str' in i&&i.str.trim()))
              p.reviewKey=undefined
          }catch{p.reviewKey=undefined}
        }
        sheet.cleanup()
      }
      finish(p.text,undefined,{reviewed:p.reviewed,reviewKey:p.reviewKey})
    }
    void render().catch(()=>finish('','无法显示此页，请下载原件查看。'))
    return ()=>{active=false;drawing?.cancel()}
  },[view,doc.id,doc.revision,page])
  const loaded=info?.number===page
  return <div className={'reader '+(loaded&&!info.error?'loaded':'')} aria-busy={!loaded}>
    {!loaded&&<p className="empty" role="status">正在打开资料…</p>}
    {loaded&&info.error&&<p className="empty error" role="alert">{info.error}</p>}
    {doc.format==='PDF'&&<canvas key={page} hidden={!loaded||!!info.error} ref={canvas} role="img" aria-label={doc.title+'，第 '+page+' 页'}/>}
    {view?.image&&loaded&&<img alt={doc.title} src={view.image}/>}
    {loaded&&!info.error&&doc.format==='Word'&&<div className="word-sheet">{info.text.split('\n').map((p,i)=><p key={i}>{p}</p>)}</div>}
  </div>
}
