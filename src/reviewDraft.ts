import { useEffect, useRef, useState } from 'react'
import { formatError, id, now, type Correction, type ImageRef } from './model'
import { inkPng } from './ink'
import { account, readReviewDraft, writeReviewDraft, type ReviewDraft } from './storage'
import { useApp } from './context'

type Status='loading'|'empty'|'saving'|'draft'|'saved'|'failed'
type Edits=Partial<Omit<ReviewDraft,'revision'>>

export function useReviewDraft(attemptId:string,questionId:string,previous?:Correction){
  const {apply}=useApp()
  const key=[account,'review',attemptId,questionId].join('/')
  const [entry,setEntry]=useState<ReviewDraft>()
  const [status,setStatus]=useState<Status>('loading')
  const [failure,setFailure]=useState('')
  const [reads,setReads]=useState(0)
  const [buffered,setBuffered]=useState(0)
  const current=useRef<ReviewDraft|undefined>(undefined)
  const lastWrite=useRef(Promise.resolve())
  const onBusy=(n:number)=>setBuffered(v=>Math.max(0,v+n))

  useEffect(()=>{
    let here=true
    void readReviewDraft(attemptId,questionId).then(local=>{
      if(!here)return
      // Saved ink already has an image in history. Put only user uploads in the editable gallery.
      const start=local ?? {
        revision:id(), ink:previous?.ink,
        text:previous?.text ?? '', reflection:previous?.reflection ?? '',
        images:previous?.images.filter(image=>image.id!==previous.ink?.imageId) ?? [],
        draft:new Map<string,string>(),status:previous?.state ?? '已订正', remindAt:previous?.remindAt ?? '',
      }
      current.current=start
      setEntry(start)
      setStatus(local?'draft':'empty')
      setFailure('')
    }).catch(error=>{
      if(here){setStatus('failed');setFailure('未能读取订正草稿。'+formatError(error))}
    })
    return ()=>{here=false}
  },[attemptId,questionId,reads])

  function write(next:ReviewDraft){
    setStatus('saving')
    setFailure('')
    const pending=writeReviewDraft(attemptId,questionId,next)
    lastWrite.current=pending
    void pending.then(()=>{
      if(lastWrite.current===pending)setStatus('draft')
    },error=>{
      if(lastWrite.current===pending){
        setStatus('failed')
        setFailure('订正草稿未保存，请留在本题并重试。'+formatError(error))
      }
    })
    return pending
  }
  function change(fields:Edits){
    const next={...current.current!,...fields,revision:id()}
    if(fields.images){
      const ids=new Set(fields.images.map(image=>image.id))
      next.draft=new Map([...next.draft].filter(([imageId])=>ids.has(imageId)))
    }
    current.current=next
    setEntry(next)
    return write(next)
  }
  async function flush(){
    // Both editors and the canvas synchronously enqueue their latest edits on this event.
    window.dispatchEvent(new Event('studyloop-flush'))
    await lastWrite.current
    return current.current
  }
  function retry(){
    if(!current.current){setStatus('loading');setReads(v=>v+1);return}
    window.dispatchEvent(new Event('studyloop-flush'))
    void write(current.current)
  }
  async function commit(){
    await flush()
    const value=current.current!
    const {text,reflection,status:state,remindAt,ink}=value
    const images:ImageRef[]=[...value.images]
    const files=images.flatMap(image=>{
      const url=value.draft.get(image.id)
      return url ? [{id:image.id,dataUrl:url}] : []
    })
    if(ink?.strokes.length && ink.imageId){
      if(images.length>=30)throw Error('手写订正需要一个图片位置，请将附图减少到 29 张以内。')
      images.unshift({id:ink.imageId,name:'手写订正.png',rotation:0})
      // A text-only revision can refer to the previously saved immutable raster.
      if(previous?.ink?.imageId!==ink.imageId)files.push({id:ink.imageId,dataUrl:inkPng(ink)})
    }
    const record:Correction={id:value.revision,attemptId,questionId,text,reflection,images,ink,state,createdAt:now(),remindAt:remindAt || undefined}
    await apply(s=>({...s,corrections:[...s.corrections,record]}),files)
    const committed={...value,draft:new Map<string,string>()}
    current.current=committed
    setEntry(committed)
    setStatus('saved')
    setFailure('')
  }

  const message=failure?'保存失败':buffered || status==='saving'?'正在保存草稿…':status==='draft'?'草稿已存至本机':status==='saved'?'订正已保存':'草稿自动保存到本机'
  return {key,entry,change,onBusy,flush,commit,retry,message,failure,saved:status==='saved' && !buffered}
}
