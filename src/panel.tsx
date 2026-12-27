import { useState } from 'react'
import { ChevronRight, ExternalLink, RefreshCw } from 'lucide-react'
import { choosePaper, launcher, openSite, type Launcher } from './bridge'
import { formatError, installQuestionSets, sameRecord, snapshotOf, type State } from './model'
import { useApp } from './context'
import { Empty, Notice } from './ui'
import { restoreAttempt } from './review'

export function acceptPaper(draft: State, data: Launcher) {
  if (!data.set) return draft
  const old = draft.papers.find(p=>p.id === data.set!.exam.id)
  if (old && !sameRecord(snapshotOf(draft,old),data.set)) throw Error('本机试卷 ID 已存在，内容不同。原卷保留，请在独立站点检查。')
  const next = old ? draft : installQuestionSets(draft,[data.set])
  return { ...next, papers:next.papers.map(p=>p.id===data.set!.exam.id ? {...p,chatSource:data.source} : p) }
}
export function PanelHome() {
  const {state,apply,go,toast} = useApp()
  const [data,setData]=useState(launcher!)
  const [busy,setBusy]=useState(false)
  const [failure,setFailure]=useState('')
  async function open(examId?: string) {
    setBusy(true);setFailure('')
    try {
      const data=await choosePaper(examId)
      setData(data)
      if (data.set) {
        await apply(s=>acceptPaper(s,data))
        go('library/'+data.set.subject.id+'?paper='+data.set.exam.id)
      }
    } catch(e){setFailure(formatError(e))}
    finally{setBusy(false)}
  }
  return <section className="flow room-panel">
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　CHAT</span><h1>聊天试卷</h1></div>
      <button className="btn" onClick={()=>void open()} disabled={busy}><RefreshCw size={15}/>刷新</button>
    </div>
    <Notice message={failure} kind="error"/>
    {!data.recent.length && <Empty title="暂无聊天试卷" text="请在学习对话中让 @StudyLoop 保存试卷。"/>}
    {data.recent.map(item=>{
      const draft=state.attempts.findLast(a=>a.examId===item.examId && !a.submittedAt)
      return <button key={item.examId} className="queue-item" disabled={busy} onClick={()=>draft?go('attempt/'+draft.id):void open(item.examId)}>
        <span><strong>{item.title}</strong><small>{draft?'继续作答':item.current?'来自当前对话':'打开试卷'}</small></span><ChevronRight size={17}/>
      </button>
    })}
    <div className="actions"><button className="text-button" onClick={()=>void openSite(new URL('/',data.url).href).catch(e=>toast(formatError(e),true))}><ExternalLink size={15}/>在原站打开完整题库</button></div>
    <p className="meta">草稿保存在当前面板的浏览器存储中。交卷并同步后可在原站查看。图片较多或输入不流畅时，请从原站开始作答。</p>
  </section>
}
