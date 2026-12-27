import {Monitor,Sun,Moon} from 'lucide-react'
import {useApp} from '../context'
import {formatError} from '../model'

const modes=[['light','白天',Sun],['dark','夜晚',Moon],['system','跟随系统',Monitor]] as const
export function LightMode(){
  const {state,apply,toast}=useApp()
  return <div className="room-mode" role="radiogroup" aria-label="外观明暗">
    {modes.map(([value,label,Icon])=><label key={value} title={label}>
     <input type="radio" name="room-mode" checked={state.theme===value} aria-label={label} onChange={()=>{
       void apply(s=>({...s,theme:value})).catch(e=>toast(formatError(e),true))
     }}/><Icon size={16}/><span>{label}</span>
    </label>)}
  </div>
}
