// <!-- Lucian UX/UI Prompt #103 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#103 -->
import {Fragment,useState,useRef,useLayoutEffect} from 'react'
import {ArrowRight} from 'lucide-react'
import type {Scope} from '../model'
import {useApp} from '../context'
import {Popup} from './Popup'
import './lucian-103.css'

type Props={selection:Scope[];select:(path:Scope[])=>void;archived:boolean;close:()=>void}
export function ChapterPath({selection,select,archived,close}:Props){
  const {state}=useApp()
  const [path,setPath]=useState(selection)
  const nav=useRef<HTMLElement>(null)
  const [subject,chapter,section]=path
  const items=(section?[]:chapter?state.sections.filter(s=>s.chapterId===chapter.id):subject?
    state.chapters.filter(c=>c.subjectId===subject.id):state.subjects).filter(s=>archived||!s.archived)
  useLayoutEffect(()=>nav.current?.querySelector<HTMLButtonElement>('[aria-current]')?.focus({preventScroll:true}),[path])
  return <Popup close={close} label="选择科目与章节">
    <div className="path-sheet"><div className="ux u103" onKeyDown={e=>{
      if(e.key==='Escape'&&path!==selection){e.stopPropagation();e.preventDefault();setPath(selection)}
    }}>
      <nav ref={nav} aria-label="当前试卷范围">
        {[{name:'全部科目'},...path].map((scope,i)=><Fragment key={i}>
          {i>0&&<span aria-hidden="true">/</span>}
          <button type="button" data-i={i} aria-current={i===path.length?'page':undefined} onClick={()=>setPath(path.slice(0,i))}>{scope.name}</button>
        </Fragment>)}
      </nav>
      <div className="places">
        {items.map((child,i)=><button type="button" className="place" data-child={i} key={child.id} onClick={()=>setPath([...path,child])}>
          <span aria-hidden="true">▱</span>{child.name}{child.archived?'（归档）':''}
        </button>)}
        {!items.length&&<p className="empty">{section?'已选到小节':chapter?'本章还没有小节':subject?'该科目还没有章节':'还没有科目'}</p>}
      </div>
    </div>
    <button className="btn primary" type="button" onClick={()=>{select(path);close()}}>查看{section?'本节':chapter?'本章':subject?'本科目':'全部'}试卷<ArrowRight size={15}/></button>
    </div>
  </Popup>
}
