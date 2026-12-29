import {z} from 'zod'
import {service} from '../learning/client'
import {account} from '../storage'
import {info,listPage,point,historyPage,permission,shelfCounts,directoryPage,learningPage,learningReceipt,
  type AtlasContent,type AtlasDirectory,type AtlasPermission,type AtlasSummary,type LearningInput} from './model'

export const counts=()=>service('atlas','counts',{},shelfCounts)
// Refresh when returning from ChatGPT, including browsers that only emit a
// visibility change. Coalesce the two events without polling in the background.
export function onAtlasReturn(refresh:()=>void){
  let timer:number|undefined
  const reload=()=>{
    window.clearTimeout(timer)
    if(document.hidden||document.querySelector('dialog[open]'))return
    timer=window.setTimeout(()=>{
      if(!document.hidden&&!document.querySelector('dialog[open]'))refresh()
    },80)
  }
  window.addEventListener('focus',reload)
  document.addEventListener('visibilitychange',reload)
  return ()=>{
    window.clearTimeout(timer)
    window.removeEventListener('focus',reload)
    document.removeEventListener('visibilitychange',reload)
  }
}
export const getInfo=(subjectId:string)=>service('atlas','chatInfo',{subjectId},info)
export const allow=(subjectId:string,expected:AtlasPermission,value:AtlasPermission)=>
  service('atlas','permission',{subjectId,expected,permission:value},permission)
export const detail=(id:string)=>service('atlas','get',{id},point)
export const historyOf=(id:string,before?:number)=>service('atlas','history',{id,before},historyPage)
export const save=(value:AtlasContent,expectedVersion:number)=>service('atlas','save',{point:value,expectedVersion},point)
export const confirm=(id:string,expectedVersion:number,expectedLearningRevision:number,skipLearning:boolean)=>
  service('atlas','confirm',{id,expectedVersion,expectedLearningRevision,skipLearning},point)
export const dismiss=(id:string,expectedVersion:number)=>service('atlas','dismiss',{id,expectedVersion},point.nullable())
export const readLearning=(id:string,before?:number)=>service('atlas','learning',{id,before},learningPage)
export const record=(input:LearningInput)=>service('atlas','record',input,learningReceipt)
export const connectDirectory=(path:AtlasDirectory)=>service('atlas','connect',path,z.strictObject({connected:z.literal(true),sectionId:z.string()}))

export async function loadDirectories(active:()=>boolean){
  const items:AtlasDirectory[]=[]
  let after:string|undefined
  do{
    const page=await service('atlas','directories',{after},directoryPage)
    if(!active())break
    items.push(...page.items)
    after=page.next??undefined
  }while(after)
  return items
}
export async function loadCatalog(subjectId:string,active:()=>boolean){
  const items:AtlasSummary[]=[]
  let after:string|undefined
  do{
    const page=await service('atlas','list',{subjectId,after},listPage)
    if(!active())break
    items.push(...page.items)
    after=page.next??undefined
  }while(after)
  return items
}

// Keep only locations and camera state for this tab and account. Never store lesson text or grants.
export function readPosition(key:string){
  try{return sessionStorage.getItem('atlas:'+account+':'+key)??''}catch{return ''}
}
export function remember(key:string,value:string){
  try{sessionStorage.setItem('atlas:'+account+':'+key,value)}catch{ /* Optional on restricted browsers. */ }
}
