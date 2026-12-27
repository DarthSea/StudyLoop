import { useEffect, useState } from 'react'
import type { Ink } from './model'
import { account, readScratch, writeScratch } from './storage'
import { InkPad } from './inkPad'
import type { InkTools } from './inkTools'

// Scratch work deliberately has no access to answer mutation, image rendering
// or the submission queue. A local storage failure must not block an exam.
export function ScratchPad({attemptId,questionId,number,deadline,tools,inline}:{
  attemptId:string; questionId:string; number:number; deadline?:string; tools:InkTools; inline:boolean
}){
  const [initial,setInitial]=useState<Ink|null>()
  const [failed,setFailed]=useState(false)
  const [reload,setReload]=useState(0)
  const [busy,setBusy]=useState(0)
  useEffect(()=>{
    let mounted=true
    void readScratch(attemptId,questionId).then(doc=>{
      if(mounted){setInitial(doc ?? null);setFailed(false)}
    }).catch(()=>{if(mounted)setFailed(true)})
    return ()=>{mounted=false}
  },[attemptId,questionId,reload])
  const save=async(sheet:Ink)=>{
    setBusy(n=>n+1)
    try {
      await writeScratch(attemptId,questionId,sheet)
      setFailed(false)
    } catch(error){
      setFailed(true)
      throw error
    } finally {setBusy(n=>Math.max(0,n-1))}
  }
  const label='第 '+number+' 题草稿纸'
  return <section className="scratch-pad" aria-label={label}>
    {inline && <div className="scratch-label"><strong>草稿纸</strong><span>仅本机保存，不随卷提交</span></div>}
    {failed && <div className="scratch-error" role="alert">
      {initial===undefined?'本机草稿读取失败。':'草稿未能保存到本机。'}仍可正常选答和交卷。
      <button className="text-button" onClick={()=>initial===undefined ? setReload(n=>n+1) : window.dispatchEvent(new Event('studyloop-flush'))}>重试</button>
    </div>}
    {initial!==undefined && <>
      <InkPad key={questionId} value={initial ?? undefined} label={label} tools={tools} deadline={deadline}
        draftKey={[account,'scratch',attemptId,questionId,'local'].join('/')} compact={false} scratch
        onSave={save} onBusy={delta=>setBusy(n=>Math.max(0,n+delta))}/>
      {!failed && busy>0 && <small className="scratch-saving">正在保存草稿…</small>}
    </>}
  </section>
}
