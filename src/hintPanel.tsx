import {useState,type ReactNode} from 'react'
import {Lightbulb,LockKeyhole,ChevronDown} from 'lucide-react'
import type {Attempt,Question} from './model'
import {assistance,canAsk,progress,reference,itemOf,numerals,stages,type HintAction,type Target} from './hintModel'
import {Markdown,Modal} from './ui'

function generic(q:Question,partId?:string){
  const tags=q.tags.length?'围绕知识点「'+q.tags.slice(0,3).join('、')+'」检查定义。':'先确定本题考查的概念。'
  const methods:Record<Question['type'],string[]> = {
    single:['逐项检验是否符合题干的限制，不要仅凭熟悉程度选择。','尝试构造反例，排除不满足条件的选项。'],
    multiple:['逐项独立判断，不要假设正确选项的个数。','分别写出每一项成立或不成立的理由，再检查遗漏。'],
    trueFalse:['区分命题的前提与结论，留意量词。','尝试找反例；找不到反例时再尝试证明。'],
    blank:['确定待求量的类型、单位和约束。','将已知条件代入合适的表达式，并检查结果范围。'],
    short:['把问题分解成要回答的几个要点。','为每个要点补充一个定义、理由或例子。'],
    calculation:['列出已知量与未知量，选择满足条件的关系式。','先写出符号表达式再代入数据；检查单位和边界。'],
    proof:['明确前提、结论与可用定理，考虑直接证明或反证法。','列出一个能从前提推出的中间命题，再尝试连接结论。'],
    programming:['明确输入、输出和边界条件，再选择适合的数据结构。','手工跟踪一个小输入以及空值或边界输入，检查状态更新。'],
    composite:['只分析当前小问，列出它依赖的公共条件。','把当前小问拆成若干中间目标，核对每一步是否由已知条件推出。']
  }
  return [tags+' 标记已知条件与待求目标。',...methods[partId?'composite':q.type]]
}
export function HintPanel({attempt,question,partId,busy,onAction}:{attempt:Attempt;question:Question;partId?:string;busy:boolean;onAction:(target:Target,action:HintAction)=>Promise<void>}){
  const [open,setOpen]=useState(false),[active,setActive]=useState<number>(),[confirm,setConfirm]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('')
  const entry=progress(attempt,question.id,partId)
  const piece=itemOf(question,partId)
  if(!piece||attempt.mode!=='practice'||attempt.deadline)return null
  const target={questionId:question.id,partId}
  const level=entry?.level??0
  const prepared=piece.hints
  const items=prepared??generic(question,partId)
  const solution=reference(piece)
  const finished=!!attempt.submittedAt
  const revealed=!!entry?.revealedAt
  const selected=active??Math.max(1,level)
  const run=async(action:HintAction)=>{
    setSaving(true);setError('')
    try{await onAction(target,action);if(action.type==='level')setActive(action.level);else setConfirm(false)}
    catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setSaving(false)}
  }
  let content:ReactNode
  if(finished||revealed){
    content=<div className="sl-hint-content"><div className="meta">{revealed?'已提前查看解答 · 对应作答已锁定':assistance(attempt,question.id,partId)}</div>
      {solution?<Markdown text={solution}/>:<p className="meta">本项未提供参考解答，等待批改。</p>}</div>
  }else{
    content=<div className="sl-hint-content">
      <p className="meta">{prepared?'出题时预备提示':'通用解题引导（非 AI 实时生成）'} · 不扣分，记录最高使用级别</p>
      <div className="sl-hint-steps" role="group" aria-label="提示等级">{stages.map((stage,i)=><button key={stage} type="button" className={'btn small '+(selected===i+1&&i<level?'active':'')} aria-pressed={selected===i+1&&i<level} disabled={saving||busy||i>level} onClick={()=>i<level?setActive(i+1):void run({type:'level',level:i+1})}>{numerals[i]}级 · {stage}{i>level&&<LockKeyhole size={12}/>}</button>)}</div>
      {level>0&&<Markdown text={items[Math.min(selected,level)-1]}/>}
      <div className="actions wrap">{level<3&&<button className="btn small" type="button" disabled={busy||saving||!canAsk(attempt)} onClick={()=>void run({type:'level',level:level+1})}>{level===0?'查看一级提示':'解锁下一级'}</button>}
      {solution&&<button className="text-button" type="button" disabled={busy||saving} onClick={()=>setConfirm(true)}>查看完整解答</button>}</div>
    </div>
  }
  return <section className="sl-hint" aria-label={(partId?'小问 '+partId:'本题')+'答题提示'}>
    <button type="button" className="sl-hint-toggle" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Lightbulb size={16}/><strong>{finished||revealed?'参考解答':'答题提示'}</strong><span>{revealed?'已查看解答':level?numerals[level-1]+'级已使用':finished?'查看':'按需展开'}</span><ChevronDown size={15}/></button>
    {open&&content}{error&&<p className="meta" role="alert">{error}</p>}
    {confirm&&<Modal title="放弃本项独立作答？" close={()=>setConfirm(false)}><div className="flow"><p>确认后只锁定当前{partId?'小问':'题目'}的原作答，并显示参考解答。其他题目仍可独立完成，提示记录不会扣分。</p><div className="actions end"><button className="btn" onClick={()=>setConfirm(false)}>继续独立作答</button><button className="btn primary" disabled={busy||saving} onClick={()=>void run({type:'reveal',confirmed:true})}>确认查看解答</button></div></div></Modal>}
  </section>
}