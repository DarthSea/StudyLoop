// <!-- Lucian UX/UI Prompt #102 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#102 -->
import {useEffect,useId,useState,type ReactNode} from 'react'
import {Archive,ChevronDown,FileText,Folder,FolderOpen,FolderTree,Library,Pencil,Plus} from 'lucide-react'
import {useApp} from '../context'
import type {Scope} from '../model'
import {Book} from './Book'
import {ArchiveSwitch} from './Choices'
import './lucian-102.css'

export type Level='subjects'|'chapters'|'sections'
type Props={
  subjects:Scope[];selection:Scope[];select:(path:Scope[])=>void;archived:boolean;toggle:(v:boolean)=>void
  edit:(level:Level,item:Scope)=>void;add:(level:Level,parentId?:string)=>void
}
export function CourseTree({subjects,selection,select,archived,toggle,edit,add}:Props){
  const {state}=useApp()
  const [drawer,openDrawer]=useState(false)
  const [closed,collapse]=useState<string[]>([])
  const id=useId()
  const [subject,chapter,section]=selection
  useEffect(()=>collapse([]),[subject?.id,chapter?.id,section?.id])
  const compactLabel=section?.name??chapter?.name??subject?.name??'全部试卷'
  function addButton(level:Level,parentId?:string){
    return <button className="tree-add" type="button" onClick={()=>add(level,parentId)}>
      <Plus size={14}/>{level==='chapters'?'新增章节':'新增小节'}
    </button>
  }
  function branch(level:Level,path:Scope[],children?:ReactNode){
    const item=path[path.length-1],depth=path.length-1
    const active=selection[depth]?.id===item.id
    const folder=level!=='sections'
    const key=level+'-'+item.id
    const expanded=active&&folder&&!closed.includes(key)
    const controls=id+key
    const visible=active&&selection.length===path.length
    function view(){
      if(active&&folder&&visible){
        collapse(old=>expanded?[...old,key]:old.filter(x=>x!==key))
        return
      }
      select(path)
      if(!folder)openDrawer(false)
    }
    return <div className={'tree-node '+level} key={item.id}>
      <div className="node-head">
        <button type="button" className={folder?'folder':'file'}
          aria-expanded={folder?expanded:undefined} aria-controls={folder?controls:undefined}
          aria-pressed={folder?undefined:visible} aria-current={visible&&folder?'true':undefined}
          onClick={view} title={item.name}>
          {folder&&<span className="arrow" aria-hidden="true">›</span>}
          {level==='subjects'?<Book subject={item} ordinal={state.subjects.indexOf(item)} small/>:
            folder?expanded?<FolderOpen size={15}/>:<Folder size={15}/>:<FileText size={14}/>}
          <span className="node-text">{item.name}</span>{item.archived&&<Archive size={13} aria-label="已归档"/>}
        </button>
        <button type="button" className="node-manage" title={'管理 '+item.name} aria-label={'管理 '+item.name}
          onClick={()=>edit(level,item)}><Pencil size={14}/></button>
      </div>
      {folder&&<div className="branch" id={controls} hidden={!expanded}>{expanded&&children}</div>}
    </div>
  }
  return <aside className="card course-tree" aria-label="科目目录">
    <h2>科目目录</h2>
    <button type="button" className="catalog-toggle" aria-controls={id} aria-expanded={drawer} onClick={()=>openDrawer(!drawer)}>
      <FolderTree size={17}/><strong>科目目录</strong><span>{compactLabel}</span><ChevronDown size={16}/>
    </button>
    <div className="catalog-body" id={id} data-open={drawer}>
      <div className="ux u102">
        <button type="button" className="file tree-root" aria-pressed={!subject} onClick={()=>{select([]);openDrawer(false)}}>
          <Library size={17}/>全部试卷
        </button>
        {subjects.map(s=>branch('subjects',[s],s.id===subject?.id&&<>
          {state.chapters.filter(c=>c.subjectId===s.id&&(archived||!c.archived)).map(c=>branch('chapters',[s,c],c.id===chapter?.id&&<>
            {state.sections.filter(p=>p.chapterId===c.id&&(archived||!p.archived)).map(p=>branch('sections',[s,c,p]))}
            {addButton('sections',c.id)}
          </>))}
          {addButton('chapters',s.id)}
        </>))}
      </div>
      <ArchiveSwitch checked={archived} change={toggle}>显示归档内容</ArchiveSwitch>
    </div>
  </aside>
}
