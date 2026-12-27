import {useState} from 'react'
import {z} from 'zod'
import {Clipboard,Download,Trash2,ShieldCheck} from 'lucide-react'
import {ArchiveSwitch} from '../design/Choices'
import {formatDate,formatError,id} from '../model'
import {copyText,Dialog} from './Common'
import {handoffText,type Entry} from './history'
import {relayRecord,relayRequest,type RelayRecord} from './handoff'
import {service} from './client'

function download(text:string){
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=url;a.download='StudyLoop-学习接力.txt';document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export function Relay({entry,close,stored,added,revoked}:{entry?:Entry;close:()=>void;stored:RelayRecord[];added:(r:RelayRecord)=>void;revoked:(id:string)=>void}){
  const [include,toggle]=useState(false),[custom,edit]=useState<string>(),[notice,report]=useState(''),[error,warn]=useState('')
  const [saved,setSaved]=useState<RelayRecord>(),[confirm,ask]=useState(''),[busy,wait]=useState(false)
  const [key,fresh]=useState(id)
  const text=custom??(entry?handoffText(entry,include):'')
  function reset(){report('');warn('');fresh(id())}
  async function copy(value:string){
    report(await copyText(value)?'已复制。请在你选择的学习对话中粘贴发送。':'无法自动复制，请选中上面的文字手动复制。')
  }
  async function save(){
    wait(true);warn('');report('')
    try{
      const item=await service('handoffs','save',{id:key,summary:text.trim(),confirmed:true},relayRecord)
      if(item.id!==key||item.summary!==text.trim())throw Error('保存回执不匹配，请在已保存的摘要中核对。')
      added(item);setSaved(item)
    }catch(e){warn(formatError(e))}
    finally{wait(false)}
  }
  async function revoke(n:string){
    wait(true);warn('');report('')
    try{
      await service('handoffs','revoke',{id:n},z.object({revoked:z.literal(true)}))
      revoked(n);ask('');report('已撤回，此编号不能再读取摘要。')
    }catch(e){warn(formatError(e))}
    finally{wait(false)}
  }
  const view=(item:RelayRecord)=><article className="stack relay-item" key={item.id}>
    <small>{formatDate(item.createdAt)} 保存 · {formatDate(item.expiresAt)} 失效</small>
    <div className="soft relay-summary">{item.summary}</div>
    <label className="field">在新对话中选择 @StudyLoop 后粘贴<textarea readOnly rows={3} value={relayRequest(item.id)} onFocus={e=>e.currentTarget.select()}/></label>
    <div className="bar">
      {!entry&&(confirm===item.id?<><button className="btn" onClick={()=>ask('')}>取消</button>
        <button className="btn delete" disabled={busy} onClick={()=>revoke(item.id)}>确认撤回</button></>:
        <button className="text-link" disabled={busy} onClick={()=>ask(item.id)}><Trash2 size={15}/>撤回</button>)}
      <button className="btn" onClick={()=>copy(item.summary)}>复制摘要</button>
      <button className="btn primary" onClick={()=>copy(relayRequest(item.id))}><Clipboard size={16}/>复制接力请求</button>
    </div></article>
  return <Dialog title={entry?saved?'已保存接力摘要':'预览接力摘要':'已保存的接力'} close={()=>{if(!busy)close()}} size="wide">
    <div className="stack">
      {saved?view(saved):entry?<><small>只包含下面的文字。不会上传手写图、附件或聊天记录。可直接复制到新对话，或确认后保存到私人站。</small>
        {entry.attempt&&entry.done>0&&(custom===undefined?<ArchiveSwitch checked={include} change={v=>{toggle(v);reset()}}>附上作答节选</ArchiveSwitch>:
          <button className="text-link" onClick={()=>{edit(undefined);reset()}}>恢复自动摘要</button>)}
        <label className="field">接力内容<textarea className="relay-summary" value={text} rows={8} maxLength={6000} disabled={busy} onChange={e=>{edit(e.target.value);reset()}}/></label>
        <small>保存后 7 天内可以用编号让 @StudyLoop 读取。可在“已保存的接力”撤回。原作答仍在当前设备。</small>
        <div className="bar right"><button className="btn" disabled={!text.trim()} onClick={()=>download(text)}><Download size={16}/>下载摘要</button>
          <button className="btn" disabled={!text.trim()} onClick={()=>copy(text)}>复制摘要</button>
          <button className="btn primary" disabled={busy||!text.trim()} onClick={save}><ShieldCheck size={16}/>确认保存 7 天</button></div></>:
        <><small>仅本账号可凭编号读取。撤回后，已经复制或发送的文字仍会留在相应对话里。</small>
          {stored.length?stored.map(view):<p className="empty">没有有效的接力摘要。</p>}</>}
      {error&&<p className="error" role="alert">{error}</p>}
      {notice&&<p className="receipt-ok" role="status">{notice}</p>}
    </div>
  </Dialog>
}
