import {useLayoutEffect,useRef,type ReactNode} from 'react'
import {X} from 'lucide-react'

export function Popup({label,close,children,extra}:{label:string;close:()=>void;children:ReactNode;extra?:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const el=ref.current!
    const focus=document.activeElement as HTMLElement|null
    el.showModal()
    return ()=>{el.close();if(focus?.isConnected)focus.focus({preventScroll:true})}
  },[])
  return <dialog ref={ref} className="mist-modal" aria-label={label} onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{if(e.target===ref.current)close()}}>
    <div className="pop-head"><span>{label}</span><button autoFocus className="pop-x" aria-label="关闭弹窗" onClick={close}><X size={18}/></button></div>
    {children}
    {extra}
  </dialog>
}
