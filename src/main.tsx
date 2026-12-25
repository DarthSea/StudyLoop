import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownToLine, ArrowLeft, BookOpen, ChartNoAxesCombined, CalendarDays, ChevronRight, Pin, PinOff, CircleHelp, CloudDownload, HardDrive, Infinity as Loop, FileCheck2, Import, LayoutDashboard, Menu, Moon, NotebookPen, Settings, Sun, X } from 'lucide-react'
import { context, type Apply } from './context'
import { formatError, type State } from './model'
import { loadState, selectLibrary, subscribe, updateState } from './storage'
import { useDesktop } from './desktop'
import { Dashboard, AnalysisPage, BatchPage, WrongsPage } from './dashboard'
import { LibraryPage } from './library'
import { ImportPage } from './import'
import { AttemptPage, expireAttempts, PrintPage } from './attempt'
import { ResultsPage, ReviewPage } from './results'
import { ProtocolPage, SettingsPage } from './settings'
import { ChatImports, hosted, useCloudSync } from './cloud'
import { Empty, Notice } from './ui'
import { useReviewFeed, restoreAttempt, sendForReview } from './review'
import { acceptPaper, PanelHome } from './panel'
import { inPanel, panelVersion } from './reviewProtocol'
import { launcher } from './bridge'
import './style.css'
import './v3.css'

const groups = [
  { title: '学习工作台', links: [
    { path: 'home', name: '学习仪表盘', icon: LayoutDashboard },
    { path: 'library', name: '科目与试卷', icon: BookOpen },
    { path: 'import', name: '题目导入', icon: Import },
    ...(hosted ? [{ path: 'cloud', name: '聊天导入', icon: CloudDownload }] : []),
    { path: 'results', name: '成绩与批改', icon: FileCheck2 },
    { path: 'wrongs', name: '错题本', icon: NotebookPen },
    { path: 'analysis', name: '学习分析', icon: ChartNoAxesCombined },
  ] }, { title: '数据与设置', links: [
    { path: 'batch', name: '批量导出', icon: ArrowDownToLine },
    { path: 'protocol', name: 'AI 对接协议', icon: CircleHelp },
    { path: 'settings', name: '设置与备份', icon: Settings },
  ] },
]
const currentRoute = () => location.hash.slice(1) || (inPanel ? 'panel' : 'home')

function App() {
  const [state, setState] = useState<State>()
  const [fatal, setFatal] = useState('')
  const [outdated,setOutdated]=useState(false)
  useEffect(()=>{
    if (!inPanel) return
    const notify=()=>setOutdated(true)
    window.addEventListener('studyloop-version-changed',notify)
    return ()=>window.removeEventListener('studyloop-version-changed',notify)
  },[])
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const nextHour = new Date(today)
    nextHour.setHours(today.getHours() + 1, 0, 0, 0)
    const timer = setTimeout(() => setToday(new Date()), Math.max(0, nextHour.getTime() - Date.now()))
    return () => clearTimeout(timer)
  }, [today])
  const [route, setRoute] = useState(currentRoute)
  const [menu, setMenu] = useState(false)
  const [pinned,setPinned] = useState(()=>{try{return sessionStorage.getItem('studyloop-pin')==='1'}catch{return false}})
  const hover = useRef(0)
  const cancelHover = () => window.clearTimeout(hover.current)
  const setPin = (active:boolean) => {
    setPinned(active)
    try { sessionStorage.setItem('studyloop-pin',active?'1':'0') } catch { /* session storage is optional */ }
  }
  useEffect(()=>{
    const close=(e:KeyboardEvent)=>{
      if (e.key==='Escape' && !e.isComposing && (menu || pinned) && !document.querySelector('dialog[open]')) {
        cancelHover();setPin(false);setMenu(false); document.getElementById('show-sidebar')?.focus()
      }
    }
    window.addEventListener('keydown',close)
    return ()=>{cancelHover();window.removeEventListener('keydown',close)}
  },[menu,pinned])
  const [notification, setNotification] = useState<{ message: string; error: boolean; stamp: number }>()
  const go = useCallback((path: string) => {
    setRoute(path)
    location.hash = path
    setMenu(false)
    window.scrollTo({ top: 0 })
  }, [])
  const toast = useCallback((message: string, error = false) => setNotification({ message, error, stamp: Date.now() }), [])
  const apply: Apply = useCallback(async (transform, images, remove) => {
    const next = await updateState(transform, images, remove)
    setState(next)
    return next
  }, [])
  const cloudSync = useCloudSync(Boolean(state), apply)
  const desktop = useDesktop(cloudSync.sync)
  const review = useReviewFeed(Boolean(state),apply)
  useEffect(() => {
    void loadState().then(async draft=>{
      if (inPanel && launcher) {
        const data=launcher
        if (data.attemptId) {
          await restoreAttempt(data.attemptId,apply)
          go('attempt/'+data.attemptId)
          return
        }
        if (data.set) {
          await apply(s=>acceptPaper(s,data))
          go('library/'+data.set.subject.id+'?paper='+data.set.exam.id)
          return
        }
      }
      setState(draft)
    }).catch(error => setFatal(formatError(error)))
    return subscribe(() => void loadState(false).then(setState).catch(error => toast(formatError(error), true)))
  }, [toast])
  useEffect(() => {
    const navigate = () => { setRoute(currentRoute()); setMenu(false); window.scrollTo({ top: 0 }) }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = state?.theme ?? 'system'
  }, [state?.theme])
  useEffect(() => {
    if (!notification) return
    const timer = setTimeout(() => setNotification(undefined), notification.error ? 8500 : 5300)
    return () => clearTimeout(timer)
  }, [notification])
  useEffect(() => {
    if (!state) return
    const set = state.attempts.filter(a => a.deadline && !a.submittedAt)
    if (!set.length) return
    const delay = Math.min(...set.map(a => Date.parse(a.deadline!))) - Date.now()
    const timer = setTimeout(() => {
      // The final buffered edit is queued before the transaction which locks the answer.
      window.dispatchEvent(new Event('studyloop-flush'))
      const outgoing:string[]=[]
      void apply(s=>expireAttempts(s,outgoing)).then(next=>{
        for(const id of outgoing) {
          const attempt=next.attempts.find(a=>a.id===id)
          if (attempt) void sendForReview(attempt,apply).catch(e=>toast(formatError(e),true))
        }
      }).catch(e=>toast(formatError(e),true))
    },Math.min(2147483647, Math.max(1, delay)))
    return () => clearTimeout(timer)
  }, [state, apply, toast])
  if (!state) return <div className="boot"><div className="wordmark"><span className="brand-icon"><Loop size={34} strokeWidth={2.6} /></span>StudyLoop</div>
    {fatal ? <Notice kind="error" message={'无法打开浏览器数据库。' + fatal} /> : <p className="muted">正在读取本地学习数据…</p>}</div>
  const [pathname, query] = route.split('?')
  const [page, first, second] = pathname.split('/')
  const params = new URLSearchParams(query)
  const attempt = state.attempts.find(a => a.id === first)
  const question = attempt?.snapshot.exam.questions.find(q => q.id === second)
  const activePages: Record<string, string> = {
    attempt: attempt?.submittedAt ? 'results' : 'library',
    print: 'results',
    review: 'wrongs',
  }
  const active = activePages[page] ?? page
  const currentLink = groups.flatMap(group => group.links).find(link => link.path === active)
  const navName = page === 'attempt' ? (attempt?.submittedAt ? '查看答卷' : '正在作答') : currentLink?.name ?? '学习工作台'
  const missing = <Empty title="没有找到这条记录" text="可以返回题库或成绩页面。"><button className="btn" onClick={() => go('home')}><ArrowLeft size={16} />返回首页</button></Empty>
  let content: ReactNode
  switch (page) {
    case 'panel': content = inPanel ? <PanelHome/> : missing; break
    case 'home': content = <Dashboard today={today} />; break
    case 'library': content = <LibraryPage initialSubject={first} initialPaper={params.get('paper')} key={route} />; break
    case 'import': content = <ImportPage params={params} key={route} />; break
    case 'cloud': content = hosted ? <ChatImports {...cloudSync} desktop={desktop} /> : missing; break
    case 'attempt': content = attempt ? <AttemptPage attempt={attempt} key={attempt.id} /> : missing; break
    case 'print': content = attempt ? <PrintPage attempt={attempt} key={attempt.id} /> : missing; break
    case 'results': content = <ResultsPage key={route} attemptId={first} tab={params.get('tab') ?? ''} />; break
    case 'wrongs': content = <WrongsPage />; break
    case 'review': content = attempt && question ? <ReviewPage attempt={attempt} question={question} chosenGrade={params.get('grading') ?? undefined} key={route} /> : missing; break
    case 'analysis': content = <AnalysisPage />; break
    case 'batch': content = <BatchPage initialMode={params.get('mode')} key={route} />; break
    case 'protocol': content = <ProtocolPage />; break
    case 'settings': content = <SettingsPage />; break
    default: content = missing
  }
  const theme = state.theme === 'dark' || state.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches
  const writing = page === 'attempt' && attempt && !attempt.submittedAt
  const visible = menu || pinned
  const dismiss = () => { cancelHover(); setMenu(false) }
  const close = () => { setPin(false);dismiss(); document.getElementById('show-sidebar')?.focus() }
  const home = inPanel ? 'panel' : 'home'
  const mark = <><span className="brand-icon"><Loop size={21} strokeWidth={2.4}/></span><span>StudyLoop</span></>
  return <context.Provider value={{ state, go, apply, toast, setState }}>
    <div className={'app ' + (page==='print'?'printing ':'') + (writing?'writing ':'') + (inPanel?'panel-app':'')}>
      {!visible && <div className="nav-edge" aria-hidden="true" onPointerEnter={e=>{
        if(e.pointerType==='mouse') { cancelHover();hover.current=window.setTimeout(()=>setMenu(true),115) }
      }} onPointerLeave={cancelHover} onClick={()=>setMenu(true)}><ChevronRight size={13}/></div>}
      {menu && !pinned && <button tabIndex={-1} className="nav-overlay" aria-label="收起导航" onClick={dismiss}/>}
      <aside className={'sidebar '+(visible?'open':'')} id="navigation" inert={!visible}
        onPointerEnter={cancelHover}
        onPointerLeave={e=>{if (e.pointerType==='mouse' && !pinned && !e.currentTarget.matches(':focus-within')) {
          cancelHover();hover.current=window.setTimeout(()=>setMenu(false),240)
        }}}>
        <div className="toolbar"><a href={'#'+home} className="wordmark" onClick={()=>go(home)}>{mark}</a>
          <button type="button" className="icon" aria-label="关闭侧栏" onClick={close}><X size={18}/></button>
        </div>
        <nav aria-label="主要导航">
          {inPanel && <div className="nav-group"><a href="#panel" onClick={dismiss} aria-current={page==='panel'?'page':undefined}><CloudDownload size={18}/>聊天试卷</a></div>}
          {groups.map(group=><div className="nav-group" key={group.title}><p>{group.title}</p>
            {group.links.map(({path,name,icon:Icon})=><a key={path} href={'#'+path} aria-current={active===path?'page':undefined} onClick={dismiss}><Icon size={17} strokeWidth={1.8}/><span>{name}</span></a>)}
          </div>)}
          <div className="nav-group"><p>我的科目</p>{state.subjects.filter(s=>!s.archived).map(s=><a key={s.id} href={'#library/'+s.id} onClick={dismiss}><BookOpen size={16}/><span>{s.name}</span></a>)}</div>
        </nav>
        <button className="sidebar-bottom" aria-pressed={pinned} onClick={()=>{ setPin(!pinned); setMenu(true) }}>
          {pinned?<PinOff size={17}/>:<Pin size={17}/>}<span>{pinned?'取消固定':'固定侧栏'}</span>
        </button>
        <a className="local-workspace" href="#settings" onClick={dismiss}><HardDrive size={15}/>本地工作区</a>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs">
            <button className="icon mobile-menu" id="show-sidebar" aria-controls="navigation" aria-expanded={visible} aria-label="打开侧栏" onClick={()=>{cancelHover();setMenu(true)}}><Menu size={19}/></button>
            <a className="wordmark" href={'#'+home} title="StudyLoop">{mark}</a>
            {inPanel && <small className="panel-version">v{panelVersion}</small>}
            <span className="crumb-divider">/</span>
            {writing ? <span className="crumb-label" title={attempt.snapshot.subject.name+' / '+attempt.snapshot.section.name}>{attempt.snapshot.subject.name}　/　{attempt.snapshot.section.name}</span>
              : page==='home'?<h1 className="crumb-label">{navName}</h1>:<strong className="crumb-label">{page==='panel'?'聊天试卷':navName}</strong>}
          </div>
          {writing ? <div id="exam-controls"/> : <div className="actions">
            <span className="today"><CalendarDays size={16}/>{today.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})}</span>
            <button className="icon theme-switch" aria-label="切换浅色或深色模式" title="切换主题" onClick={()=>void apply(s=>({...s,theme:theme?'light':'dark'})).catch(e=>toast(formatError(e),true))}>{theme?<Sun size={19}/>:<Moon size={18}/>}</button>
            <a className="icon" href="#settings" title="个人工作区设置" aria-label="个人工作区设置"><Settings size={18}/></a>
          </div>}
        </header>
        <main className="main-content" id="main">
          {outdated && !writing && <p className="sync-issue">面板已有新版。请关闭旧面板，在原聊天重新打开 StudyLoop。已保存的答卷无需重交。</p>}
          {review.issue && !writing && <div className="sync-issue"><span>批改同步暂不可用 · {review.issue}</span><button className="text-button" onClick={()=>void review.sync()}>重试</button></div>}
          {content}
        </main>
      </div>
      {notification && <div className={`toast ${notification.error ? 'error' : ''}`} role={notification.error ? 'alert' : 'status'}>{notification.message}<button className="icon" aria-label="关闭提示" onClick={() => setNotification(undefined)}><X size={16} /></button></div>}
    </div>
  </context.Provider>
}
const root = createRoot(document.getElementById('root')!)
void selectLibrary().then(() => root.render(<App />)).catch((error) => {
  root.render(<div className="boot"><h1>StudyLoop</h1><p>{inPanel?'面板连接失败。请从聊天中的原站链接打开。'+formatError(error):'暂时无法确认当前登录账号。请检查网络或重新登录后再打开。'}</p><button className="btn" onClick={() => location.reload()}>重试</button></div>)
})
