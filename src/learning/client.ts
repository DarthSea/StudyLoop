// The shared client chunk can be evaluated before main. Configure Zod before its schemas.
import '../browserValidation'
import {useEffect,useRef} from 'react'
import {z} from 'zod'
import {account} from '../storage'
import {onSite} from '../reviewProtocol'
import {latestGrade,type State} from '../model'
import {taskPage,type Task,type Progress} from './plan'

export async function service<T>(name:string,action:string,data:unknown,validator:z.ZodType<T>):Promise<T>{
  const res=await fetch('/api/studyloop/'+name,{method:'POST',cache:'no-store',credentials:'same-origin',
    headers:{'Content-Type':'application/json','X-StudyLoop-Account':account},body:JSON.stringify({action,data})})
  const response=await res.json().catch(()=>null)
  if(!res.ok||!response)throw Error(response?.error??'无法访问私人学习空间，请刷新登录后重试。')
  return validator.parse(response)
}
export async function getTasks(){
  const tasks:Task[]=[]
  let after:string|undefined
  for(;;){
    const page=await service('tasks','list',{after},taskPage)
    tasks.push(...page.tasks)
    if(!page.next)break
    after=page.next
  }
  return tasks.sort((a,b)=>a.fields.due.localeCompare(b.fields.due)||'高中低'.indexOf(a.fields.priority)-'高中低'.indexOf(b.fields.priority)||b.createdAt.localeCompare(a.createdAt))
}
export function usePlanProgress(state:State|undefined,notify:(s:string,error?:boolean)=>void){
  const delivered=useRef(new Set<string>()),running=useRef(false),current=useRef(state)
  current.current=state
  const jobs=state?.attempts.filter(a=>a.taskLink&&!a.retryOf&&a.submittedAt).map(a=>
    [a.id,a.taskLink,latestGrade(state,a.id)?.gradingId].join('/')).join(',')??''
  useEffect(()=>{
    if(!onSite||!jobs)return
    let alive=true
    const sync=async()=>{
      if(running.current||document.hidden||!current.current)return
      running.current=true
      const s=current.current
      try{
        for(const a of s.attempts){
          if(!a.taskLink||!a.submittedAt||a.retryOf)continue
          const grade=latestGrade(s,a.id)
          const key=[a.id,a.taskLink,grade?.gradingId].join('/')
          if(delivered.current.has(key))continue
          const data:Progress={link:a.taskLink,attemptId:a.id,examId:a.examId,submittedAt:a.submittedAt,gradedAt:grade?.importedAt}
          const result=await service('tasks','progress',data,z.object({changed:z.boolean()}))
          delivered.current.add(key)
          if(result.changed)window.dispatchEvent(new Event('plans-updated'))
        }
      }catch{if(alive)notify('任务进度尚未同步，恢复连接后重试。答卷仍在本机。',true)}
      finally{running.current=false;if(!alive&&current.current!==s)window.dispatchEvent(new Event('plans-retry'))}
    }
    const events=['online','focus','plans-retry']
    events.forEach(name=>window.addEventListener(name,sync))
    void sync()
    const handle=setInterval(()=>void sync(),90000)
    return ()=>{alive=false;clearInterval(handle);events.forEach(name=>window.removeEventListener(name,sync))}
  },[jobs,notify])
}
