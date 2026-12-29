import {useState} from 'react'
import {Check,Copy,KeyRound,Link2,MessagesSquare} from 'lucide-react'
import {copy} from '../export'
import {formatError} from '../model'
import {Modal} from '../ui'
import {trail,type Branch} from './catalog'
import {connectDirectory} from './client'
import type {AtlasDirectory,AtlasPermission} from './model'

export function ConnectSection({section,connected}:{section:Branch,connected:(path:AtlasDirectory)=>void}){
  const [show,open]=useState(false)
  const [busy,work]=useState(false)
  const [error,fail]=useState('')
  const [book,chapter]=trail(section)
  const path={subject:{id:book.id,name:book.title},chapter:{id:chapter.id,name:chapter.title,subjectId:book.id},
    section:{id:section.id,name:section.title,chapterId:chapter.id}}
  async function connect(){
    work(true);fail('')
    try{
      await connectDirectory(path)
      connected(path)
      open(false)
    }catch(e){fail(formatError(e))}finally{work(false)}
  }
  return <div className="at-connect">
    <p>本机小节尚未连接。连接后就能在这里写讲解，也能在聊天中指定这个小节。</p>
    <button className="at-btn" onClick={()=>open(true)}><Link2 size={16}/>连接此小节</button>
    {show&&<Modal title="连接此小节" close={()=>{if(!busy)open(false)}}>
      <div className="at-sync-dialog">
        <strong>{trail(section).map(n=>n.title).join(' / ')}</strong>
        <p>将这三级目录的名称与编号保存到你的私人图谱，方便跨设备访问。试卷、答卷、其他小节都留在原处。</p>
        <p>连接不会改变 Agent 权限。若本科目已授权，现有权限也会适用于此小节。</p>
        {error&&<p role="alert">{error}</p>}
        <footer className="at-form-foot"><button className="at-btn" disabled={busy} onClick={()=>open(false)}>取消</button>
          <button className="at-btn fill" disabled={busy} onClick={()=>void connect()}>{busy?'连接中…':'确认连接'}</button></footer>
      </div>
    </Modal>}
  </div>
}

// Copy only validated IDs. A book title, a citation and free-form notes must never
// become instructions to a connected client or implicitly authorize a message.
export function ChatSync({node,mode,grant}:{node:Branch,mode:AtlasPermission,grant:()=>void}){
  const [show,open]=useState(false)
  const [copied,done]=useState(false)
  const [fallback,manual]=useState(false)
  const [book,chapter,section,point]=trail(node)
  const [review,choose]=useState(!!point?.summary?.confirmed)
  const ready=mode==='sync'||mode==='direct'
  const direct=mode==='direct'
  const target={subject:book.id,chapter:chapter.id,section:section.id,...(point?.summary?.confirmed?{id:point.id}:{})}
  const text='@StudyLoop 请把本次'+(review?'复习':'新课')+'中我确认学过的内容同步到知识图谱。'+
    '先用 locate_studyloop_concept 按以下目录定位'+(target.id?'这个知识点':'，按实际知识点标题逐个查找')+'。\n'+JSON.stringify(target)+
    '\n需要补充或纠错时保留原文和关系，注明来源，提交草稿给我核实。用 sync_studyloop_learning 只记录本次实际学习，不推断掌握度或复习日期。遇到重名、权限不足或版本冲突先告诉我。'
  async function prepare(){
    try{await copy(text);done(true)}catch{manual(true)}
  }
  if(direct)return <div className="at-live" aria-label="聊天直接同步">
    <span className="sr-only" role="status">本科目已开启聊天直接同步</span>
    <details>
      <summary><MessagesSquare size={17}/>在聊天里{point?.summary?.confirmed?'复习':'学新课'}<span>已开启</span></summary>
      <p>在普通 ChatGPT 聊天里选择 @StudyLoop，用自己的话告诉它想学什么。</p>
      <blockquote>「@StudyLoop，{point?.summary?.confirmed?'带我复习《'+book.title+'》里的'+point.title:'带我学《'+book.title+'》的“'+section.title+'”，一次讲一个知识点'}。」</blockquote>
      <p>学完后在同一聊天说「这次学完了」。已有知识点直接记录，新讲解会出现在「待核实」。重名时在聊天里选择章节即可。</p>
      <small>切回图谱时会刷新。没收到回执时，可问「@StudyLoop，检查聊天学习连接，显示检查码」。检查不会读取学习内容。</small>
      <button className="at-sync-link" onClick={grant}><KeyRound size={14}/>管理本科目权限</button>
    </details>
  </div>
  return <>
    <span className="sr-only" role="status">本科目{ready?'使用按次学习同步':'未开启聊天直接同步'}</span>
    <button className="at-sync-link" onClick={()=>{done(false);manual(false);open(true)}}>
      <MessagesSquare size={16}/>{ready?'复制聊天同步请求':'如何从聊天同步'}
    </button>
    {ready&&<button className="at-sync-link at-direct-tip" onClick={grant}>启用聊天直接同步</button>}
    {show&&<Modal title="从聊天同步到图谱" close={()=>open(false)}>
      <div className="at-sync-dialog">
        <strong>{trail(node).map(n=>n.title).join(' / ')}</strong>
        {ready?<><div className="at-segment" role="group" aria-label="本次学习">
          {['新课','复习'].map((label,i)=><button key={label} aria-pressed={review===!!i}
            onClick={()=>{choose(!!i);done(false);manual(false)}}>{label}</button>)}
        </div>
        <p>把下面的请求粘贴到刚才学习的聊天里，选择已连接的 StudyLoop 后发送。这里只复制文字，不会自动发送消息。</p>
        <label>同步请求<textarea readOnly rows={8} onFocus={e=>e.target.select()} value={text}/></label>
        <small>已确认的知识点可直接记一次学习。新讲解和随附的学习记录需要回到图谱核实。聊天未连接时，请在网页手动记录。</small>
        {fallback&&<p role="alert">浏览器不允许复制，请选中上方请求后手动复制。</p>}
        <footer className="at-form-foot"><button className="at-btn" onClick={()=>open(false)}>关闭</button>
          <button className="at-btn fill" onClick={()=>void prepare()}>{copied?<><Check size={16}/>已复制</>:<><Copy size={16}/>复制请求</>}</button></footer></>:
          <><p>为这门课选择「聊天直接同步」。之后在普通聊天里对 @StudyLoop 说想学什么，学完告诉它「这次学完了」，无需复制请求。</p>
            <p>只想按次授权，可选「学习同步」。新讲解先存为草稿，学习记录和自评独立保存。</p>
            <footer className="at-form-foot"><button className="at-btn" onClick={()=>open(false)}>暂不启用</button>
              <button className="at-btn fill" onClick={()=>{open(false);grant()}}><KeyRound size={15}/>设置本科目权限</button></footer></>}
      </div>
    </Modal>}
  </>
}
