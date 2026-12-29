import type {Scope,State} from '../model'
import type {AtlasDirectory,AtlasLink,AtlasSummary} from './model'

// A graph connection is not a local paper import. Merge only for display and never
// overwrite, unarchive or silently relocate a local directory bearing the same ID.
export function withConnected(state:State,paths:AtlasDirectory[]){
  const subjects=new Map(state.subjects.map(s=>[s.id,s]))
  const chapters=new Map(state.chapters.map(c=>[c.id,c]))
  const sections=new Map(state.sections.map(t=>[t.id,t]))
  const conflicts=new Set<string>()
  for(const {subject,chapter,section} of paths){
    const s=subjects.get(subject.id),c=chapters.get(chapter.id),t=sections.get(section.id)
    if((s&&s.name!==subject.name)||(c&&(c.subjectId!==subject.id||c.name!==chapter.name))||
       (t&&(t.chapterId!==chapter.id||t.name!==section.name))){
      conflicts.add(section.id)
      continue
    }
    if(!s)subjects.set(subject.id,subject)
    if(!c)chapters.set(chapter.id,chapter)
    if(!t)sections.set(section.id,section)
  }
  const catalog=paths.length?{...state,subjects:[...subjects.values()],chapters:[...chapters.values()],sections:[...sections.values()]}:state
  return {catalog,conflicts}
}

export const levels=['科目','章节','小节','知识点']
export type Branch={
  path:string,id:string,title:string,depth:number,index:number,parent?:Branch,children:Branch[],
  summary?:AtlasSummary,count:number,pending:number
}
export type Relation={node:Branch,link:AtlasLink,reverse:boolean,label:string}
export function buildTree(state:State,subject:Scope,items:AtlasSummary[]){
  const paths=new Map<string,Branch>(),concepts=new Map<string,Branch>()
  const add=(s:Scope,parent?:Branch,summary?:AtlasSummary)=>{
    const path=(parent?.path??'atlas')+'/'+s.id
    const node:Branch={path,id:s.id,title:s.name,depth:parent?parent.depth+1:0,index:parent?.children.length??state.subjects.indexOf(subject),parent,children:[],summary,
      count:summary?1:0,pending:summary?.pending?1:0}
    parent?.children.push(node)
    paths.set(path,node)
    if(summary){
      concepts.set(s.id,node)
      for(let p=parent;p;p=p.parent){p.count++;p.pending+=node.pending}
    }
    return node
  }
  const root=add(subject)
  const chapters=new Map(state.chapters.filter(c=>c.subjectId===subject.id&&!c.archived).map(c=>[c.id,add(c,root)]))
  const sections=new Map<string,Branch>()
  for(const s of state.sections){
    const parent=chapters.get(s.chapterId)
    if(parent&&!s.archived)sections.set(s.id,add(s,parent))
  }
  for(const p of items){
    const parent=sections.get(p.sectionId)
    if(p.subjectId===subject.id&&parent&&parent.parent?.id===p.chapterId)add({id:p.id,name:p.title},parent,p)
  }
  return {root,paths,concepts}
}
export function trail(node:Branch){
  const path:Branch[]=[]
  for(let p:Branch|undefined=node;p;p=p.parent)path.unshift(p)
  return path
}
export function connections(node:Branch,concepts:Map<string,Branch>){
  const result:Relation[]=[]
  if(!node.summary?.confirmed)return result
  for(const link of node.summary.links){
    const target=concepts.get(link.targetId)
    if(target)result.push({node:target,link,reverse:false,label:link.type==='prerequisite'?'前置':'关联'})
  }
  for(const source of concepts.values()){
    if(!source.summary?.confirmed)continue
    const link=source.summary.links.find(l=>l.targetId===node.id)
    if(link)result.push({node:source,link,reverse:true,label:link.type==='prerequisite'?'后续':'关联'})
  }
  return result
}
export const childLabel=(node:Branch)=>node.depth===3
  ?(node.pending?'待核实':'查看讲解')
  :node.depth===2?node.count+' 个知识点':node.children.length+' '+(node.depth===0?'章':'节')+' · '+node.count+' 个知识点'
