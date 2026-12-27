import { useEffect, useRef, useState } from 'react'
import { Laptop } from 'lucide-react'
import { inkDemo } from './reviewProtocol'
import { Notice } from './ui'
import { account } from './storage'

const endpoint = '/api/studyloop/desktop'
const saved = 'studyloop-desktop-session'
const invalid = '配对码无效，请复制本机连接程序显示的完整配对码。'
type Session = { code: string; account: string }
function previous() {
  try {
    const old:Session = JSON.parse(sessionStorage.getItem(saved) || 'null')
    return old?.account === account ? old.code : ''
  } catch { return '' }
}

export function useDesktop(sync: () => Promise<void>) {
  const [status, setStatus] = useState('未连接')
  const [error, setError] = useState('')
  const session = useRef<AbortController | null>(null)
  const ready = useRef(sync)
  ready.current = sync
  function stop(forget=true) {
    session.current?.abort()
    session.current = null
    if (forget) sessionStorage.removeItem(saved)
    setStatus('未连接')
    setError('')
  }
  async function connect(raw: string) {
    stop(false)
    const code = raw.trim()
    const match = /^SL-(\d{4,5})-([a-f0-9]{48})$/.exec(code)
    if (!match || Number(match[1]) > 65535 || !account) { setError(invalid); return }
    const controller = new AbortController()
    session.current = controller
    const { signal } = controller
    setStatus('正在连接')
    const local = async (path:string, data:unknown) => {
      const init:RequestInit & {targetAddressSpace:string} = {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({key:match[2],account,data}),
        signal, credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', cache:'no-store',targetAddressSpace:'loopback',
      }
      const r = await fetch('http://127.0.0.1:' + match[1] + '/' + path, init)
      if (!r.ok) throw Error(r.status === 409 ? '此连接已绑定其他账号或站点，请使用自己的程序目录。' : invalid)
      return r.json()
    }
    try {
      await local('pair',{})
      if (signal.aborted) return
      sessionStorage.setItem(saved,JSON.stringify({code,account}))
      setStatus('已连接')
      while (!signal.aborted) {
        const job = await local('poll',{})
        if (!job.id || signal.aborted) continue
        let result
        try {
          const response = await fetch(endpoint, {
            method:'POST',headers:{'Content-Type':'application/json','X-StudyLoop-Account':account},
            credentials:'same-origin',redirect:'error',signal,body:JSON.stringify(job.params),
          })
          const data = await response.json()
          result = data.result ?? {isError:true,content:[{type:'text',text:data.error?.message || data.error || '上传未确认，请检查当前登录账号。'}]}
        } catch {
          result = {isError:true,content:[{type:'text',text:'没有收到站点回执，请先查询目录再重试。'}]}
        }
        await local('reply',{id:job.id,result})
        if (!result.isError && job.params.name === 'import_question_set') void ready.current()
      }
    } catch (e) {
      if (!signal.aborted) {
        stop(false)
        setError(e instanceof TypeError ? '本机程序未运行或浏览器未允许本地网络访问。请启动连接程序，允许访问后重新配对。' : String((e as Error).message))
      }
    }
  }
  useEffect(() => {
    if (inkDemo) return
    const code = previous()
    if (code && import.meta.env.MODE === 'hosted') void connect(code)
    const pause = () => session.current?.abort()
    const resume = (e:PageTransitionEvent) => {
      if (e.persisted && previous()) void connect(previous())
    }
    window.addEventListener('pagehide',pause)
    window.addEventListener('pageshow',resume)
    return () => { pause(); window.removeEventListener('pagehide',pause); window.removeEventListener('pageshow',resume) }
  },[])
  return {status,error,connect,stop}
}

export function DesktopPanel({desktop}: {desktop:ReturnType<typeof useDesktop>}) {
  const [input,setInput] = useState('')
  const active = desktop.status !== '未连接'
  return <section className="card flow">
    <div className="section-head wrap"><div><h2>桌面助手 · {desktop.status}</h2><p className="meta">DSH 和 Antigravity 可以查询本账号的试卷目录、保存新试卷。GPT 插件可单独使用。</p></div><Laptop size={21}/></div>
    {active ? <div className="toolbar"><span>使用桌面助手时，请保留此标签页和电脑上的连接窗口。</span><button className="btn" onClick={()=>desktop.stop()}>断开连接</button></div>
      : <form className="flow tight" onSubmit={e=>{e.preventDefault();void desktop.connect(input);setInput('')}}>
        <div className="actions wrap"><input style={{width:'min(100%, 24rem)'}} type="password" autoComplete="off" aria-label="本机配对码" placeholder="粘贴本机配对码" required value={input} onChange={e=>setInput(e.target.value)} />
          <button className="btn primary">连接本机</button></div>
        <p className="meta">请只使用自己电脑生成的配对码。连接时浏览器可能会请求本地网络访问权限。</p>
      </form>}
    <Notice kind="error" message={desktop.error}/>
  </section>
}
