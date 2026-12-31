// <!-- Lucian UX/UI Prompt #046 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#046 -->
import {useRef,useEffect,useState,useLayoutEffect,useId,type CSSProperties} from 'react'
import {useApp} from '../context'
import {directAi,onSite} from '../reviewProtocol'
import {useReadings} from '../studio/Progress'
import {archivedPaper,latestGrade} from '../model'
import {Cover} from './Shelf'

const icons={
  doc:<><path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20z"/><path d="M14 3.5v4h4"/></>,
  plus:<path d="M12 5v14M5 12h14"/>,
  moon:<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>,
  out:<path d="M12 15V4M8 8l4-4 4 4M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5"/>
}
export const mac=/Mac|iPhone|iPad/.test(navigator.platform||'')
export function Palette({close,toggle}:{close:()=>void;toggle:()=>void}) {
  const {state,go}=useApp()
  const id=useId()
  const readings=useReadings(state)
  const input=useRef<HTMLInputElement>(null)
  const body=useRef<HTMLDivElement>(null)
  const list=useRef<HTMLUListElement>(null)
  const hl=useRef<HTMLSpanElement>(null)
  const timer=useRef(0)
  const [closed,setClosed]=useState(true)
  const [query,setQuery]=useState('')
  const [act,setAct]=useState(0)
  const [done,setDone]=useState('')
  const reduce=()=>matchMedia('(prefers-reduced-motion:reduce)').matches
  const commands:{g:string;n:string;ic:keyof typeof icons;k?:string;subject?:string;run:()=>void}[]=[
    ...state.papers.filter(p=>!archivedPaper(state,p)).sort((a,b)=>Number(a.demo)-Number(b.demo)||b.updatedAt.localeCompare(a.updatedAt)).map(p=>{
      const {draft:a,record}=readings.get(p.id)??{}
      return {g:'试卷',n:p.title,ic:'doc' as const,k:a?'继续':record?latestGrade(state,record.id)?'查看成绩':'前往批改':'开始作答',
        subject:p.subjectId,
        run:()=>go(a?'attempt/'+a.id:record?'results/'+record.id:'library/'+p.subjectId+'?paper='+p.id)}
    }),
    ...(onSite?[
      {g:'快捷操作',n:'打开今日任务',ic:'doc' as const,run:()=>go('tasks')},
      {g:'快捷操作',n:'知识图谱',ic:'doc' as const,run:()=>go('atlas')},
      {g:'快捷操作',n:'查看资料库',ic:'doc' as const,run:()=>go('materials')},
      {g:'快捷操作',n:'打开学习记录',ic:'doc' as const,run:()=>go('records')},
    ]:[]),
    ...(directAi?[{g:'快捷操作',n:'AI 出题与拍题',ic:'plus' as const,run:()=>go('import?tab=ai')}]:[]),
    {g:'快捷操作',n:'成绩与批改',ic:'doc',run:()=>go('results')},
    {g:'快捷操作',n:'导入试卷',ic:'plus',run:()=>go('import')},
    {g:'快捷操作',n:'切换深浅色',ic:'moon',run:toggle},
    {g:'快捷操作',n:'打开错题本',ic:'doc',run:()=>go('wrongs')},
    {g:'快捷操作',n:'查看学习分析',ic:'doc',run:()=>go('analysis')},
    {g:'快捷操作',n:'批量导出',ic:'out',run:()=>go('batch')},
    {g:'快捷操作',n:'设置与备份',ic:'doc',run:()=>go('settings')}
  ]
  const q=query.trim().toLowerCase()
  const found=commands.filter(c=>c.n.toLowerCase().includes(q))
  function hit(name:string){
    if(!q)return name
    const i=name.toLowerCase().indexOf(q)
    return <>{name.slice(0,i)}<mark>{name.slice(i,i+q.length)}</mark>{name.slice(i+q.length)}</>
  }
  const open=()=>{clearTimeout(timer.current);setDone('');setClosed(false);input.current?.focus()}
  function fold(){
    clearTimeout(timer.current)
    setClosed(true)
    timer.current=window.setTimeout(close,reduce()?0:500)
  }
  useEffect(()=>{
    const frame=requestAnimationFrame(open)
    return ()=>{cancelAnimationFrame(frame);clearTimeout(timer.current)}
  },[])
  const last=useRef('')
  useLayoutEffect(()=>{
    const row=list.current?.querySelectorAll<HTMLElement>('.u046-op')[act]
    const bar=hl.current, box=body.current
    if(!box||!bar||!row)return
    const instant=last.current!==q||reduce()
    last.current=q
    if(instant)bar.style.transition='none'
    const top=row.offsetTop+6
    bar.style.setProperty('--y',top+'px')
    if(instant){void bar.offsetWidth;bar.style.transition=''}
    const behavior=instant?'auto':'smooth'
    if(top+row.offsetHeight>box.scrollTop+box.clientHeight)box.scrollTo({top:top+row.offsetHeight-box.clientHeight+6,behavior})
    else if(top<box.scrollTop+30)box.scrollTo({top:act===0?0:top-30,behavior})
  },[q,act,closed])
  function run(index:number){
    const c=found[index]
    if(!c||done)return
    setAct(index)
    if(!reduce())list.current?.querySelectorAll<HTMLElement>('.u046-op')[index]?.animate(
      [{transform:'scale(.97)'},{transform:'none'}],{duration:160,easing:'cubic-bezier(.16,1,.3,1)'})
    setDone(c.n)
    c.run()
    clearTimeout(timer.current)
    timer.current=window.setTimeout(fold,reduce()?0:650)
  }
  return <div className={'ux u046'+(closed?' is-closed':'')}>
    <div className="u046-pal">
      <label className="u046-field" onPointerDown={()=>{if(closed)open()}}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
        <input className="u046-in" ref={input} type="text" role="combobox" aria-expanded={!closed}
          aria-autocomplete="list" autoComplete="off" spellCheck="false" placeholder="搜索试卷或快捷操作"
          aria-label="搜索试卷或快捷操作" aria-controls={id} aria-activedescendant={found[act]&&!closed?id+'-'+act:undefined}
          value={query} onChange={e=>{if(closed||done)open();setQuery(e.target.value);setAct(0)}}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing||e.keyCode===229)return
            if(e.key==='ArrowDown'||e.key==='ArrowUp'){
              e.preventDefault()
              if(closed)open()
              else if(found.length)setAct((act+(e.key==='ArrowDown'?1:-1)+found.length)%found.length)
            }else if(e.key==='Enter'){e.preventDefault();closed?open():run(act)}
            else if(e.key==='Escape'||((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k')){
              e.stopPropagation();e.preventDefault();fold()
            }
          }}/>
        <kbd className="u046-kbd u046-key">{closed?(mac?'⌘K':'Ctrl K'):'esc'}</kbd>
      </label>
      <div className="u046-body" ref={body}>
        <span className="u046-hl" aria-hidden="true" ref={hl} style={{opacity:found.length?1:0}}/>
        <ul className="u046-list" ref={list} id={id} role="listbox" aria-label="试卷和操作">
          {found.flatMap((d,i)=>[
            d.g!==found[i-1]?.g?<li className="u046-g" role="presentation" key={'group'+i}>{d.g}</li>:null,
            <li className="u046-op" key={d.g+i+d.n} id={id+'-'+i} role="option" aria-selected={i===act}
              style={{'--i':i} as CSSProperties} onPointerMove={()=>{if(i!==act)setAct(i)}} onClick={()=>run(i)}>
              {d.subject?<Cover subject={d.subject}/>:<span className="u046-ic plain" aria-hidden="true"><svg viewBox="0 0 24 24">{icons[d.ic]}</svg></span>}
              <span title={d.n}>{hit(d.n)}</span>
              {d.k&&<kbd className="u046-kbd">{d.k}</kbd>}
            </li>
          ])}
          {!found.length&&<li className="u046-empty" role="presentation"><b>没有找到相关内容</b>试试其他关键词</li>}
        </ul>
      </div>
      <div className="u046-foot" aria-hidden="true">
        <span><kbd className="u046-kbd">↑↓</kbd>选择</span><span><kbd className="u046-kbd">↵</kbd>打开</span>
        <span className={'u046-done'+(done?' show':'')}>{done&&'已打开'}</span>
      </div>
    </div>
  </div>
}
