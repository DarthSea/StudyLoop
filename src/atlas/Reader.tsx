import {useEffect,useLayoutEffect,useState,type FormEvent} from 'react'
import {BadgeCheck,BookMarked,ChevronRight,Columns2,Eye,EyeOff,FileText,History,Link2,PencilLine,Plus,Quote,Trash2,X} from 'lucide-react'
import {formatDate,formatError} from '../model'
import {locationOf} from '../learning/material'
import {LearningCard,PendingLesson} from './Learning'
import {Markdown,Modal} from '../ui'
import {concept,type AtlasContent,type AtlasPoint,type AtlasRevision,type AtlasLink,type LearningPage} from './model'
import {confirm,detail,dismiss,historyOf,readLearning,readPosition,save} from './client'
import {trail,type Branch,type Relation} from './catalog'
import {Insignia} from './Insignia'

type Update=(result:AtlasPoint|null)=>void
type EditorProps={section:Branch,concepts:Map<string,Branch>,point?:AtlasPoint,close:()=>void,updated:Update}
function author(r:AtlasRevision){return r.author==='agent'?'Agent 提议':'手动录入'}
function status(r:AtlasRevision){return r.status==='confirmed'?'已确认':r.status==='dismissed'?'已退回':'待核实'}
function release(r:AtlasRevision){return 'v'+r.version+' · '+status(r)+' · '+author(r)}
function Note({content,recall=false}:{content:AtlasRevision,recall?:boolean}){
  return <div className="at-lesson" aria-label="知识点讲解">
    <section className="at-memory"><h3><Quote size={16}/>简记 / 口诀</h3><p>{content.mnemonic}</p></section>
    {!recall&&<>
      <section><h3>详细解释</h3><Markdown text={content.explanation}/></section>
      {content.example&&<section className="at-example"><h3>例子</h3><Markdown text={content.example}/></section>}
    </>}
  </div>
}
function Provenance({value}:{value:AtlasRevision}){
  return <div className="at-source">
    <p><FileText size={15}/>来源</p>
    <span>{value.source}</span>
    {value.references?.map(r=><a key={r.id+'/'+r.position} href={'#materials/'+r.id+'/'+r.position} target="_blank" rel="noopener noreferrer">
      <BookMarked size={15}/>{locationOf(r,r.position)}
    </a>)}
    <small>{author(value)}{value.bound?' · 已记录来源会话':''} · {formatDate(value.createdAt)}</small>
  </div>
}

function Comparison({current,others,relations,close}:{current:AtlasRevision,others:Branch[],relations:Relation[],close:()=>void}){
  const [id,select]=useState(others[0].id)
  const [other,set]=useState<AtlasPoint>()
  const [error,fail]=useState('')
  const relation=relations.find(r=>r.node.id===id)
  useEffect(()=>{
    let live=true
    fail('');set(undefined)
    detail(id).then(p=>{
      if(p.status!=='confirmed'||p.subjectId!==current.subjectId)throw Error('暂时无法对照此讲解。')
      if(live)set(p)
    }).catch(e=>{if(live)fail(formatError(e))})
    return ()=>{live=false}
  },[id,current.subjectId])
  return <Modal title="对照阅读" close={close} wide>
    <div className="at-comparison">
      <label>与「{current.title}」对照
        <select value={id} aria-label="对照知识点" onChange={e=>select(e.target.value)}>
          {others.map(n=><option key={n.id} value={n.id}>{n.title} · {n.parent!.title}</option>)}
        </select>
      </label>
      <p>{relation?[relation.label,relation.link.inferred?'推断':'明确标注',relation.link.source].join(' · '):'同一小节，未标注直接关系。'}</p>
      <div>{[current,other].map((r,index)=>r&&(!index||r.id===id)?
        <article key={r.id}><h2>{r.title} <small>v{r.version}</small></h2>
          <Note content={r}/><Provenance value={r}/>
        </article>:<p key="loading" role="status">{error||'正在读取讲解…'}</p>)}</div>
    </div>
  </Modal>
}

export function ConceptEditor({section,concepts,point,close,updated}:EditorProps){
  const current=point?.draft??point
  const [form,set]=useState<AtlasContent>(()=>{
    const chapter=section.parent!
    if(!current)return {id:crypto.randomUUID(),subjectId:chapter.parent!.id,chapterId:chapter.id,sectionId:section.id,
      title:'',mnemonic:'',explanation:'',source:'',links:[]}
    const {id,subjectId,chapterId,sectionId,title,mnemonic,explanation,example,source,links,references}=current
    return {id,subjectId,chapterId,sectionId,title,mnemonic,explanation,example,source,links,references}
  })
  const [changed,dirty]=useState(false)
  const [busy,saving]=useState(false)
  const [error,fail]=useState('')
  const available=[...concepts.values()].filter(n=>n.summary?.confirmed&&n.id!==form.id)
  const leave=()=>!changed||window.confirm('还有未保存的修改，确定放弃这些修改吗？')
  const cancel=()=>{if(!busy&&leave())close()}
  useEffect(()=>{
    if(!changed&&!busy)return
    const current=location.href
    const unload=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true}
    const route=(e:HashChangeEvent)=>{
      if(busy||!leave()){e.stopImmediatePropagation();history.replaceState(null,'',current)}
    }
    window.addEventListener('beforeunload',unload)
    window.addEventListener('hashchange',route,true)
    return ()=>{window.removeEventListener('beforeunload',unload);window.removeEventListener('hashchange',route,true)}
  },[changed,busy])
  function change(values:Partial<AtlasContent>){
    dirty(true);fail('');set({...form,...values})
  }
  function patch(i:number,data:Partial<AtlasLink>){
    change({links:form.links.map((l,j)=>i===j?{...l,...data}:l)})
  }
  async function submit(e:FormEvent){
    e.preventDefault()
    if(busy)return
    const parsed=concept.safeParse({...form,example:form.example?.trim()||undefined})
    if(!parsed.success){fail('请补齐标题、简记、详细解释和来源，并为每条关系填写依据。');return}
    saving(true);fail('')
    try{
      const result=await save(parsed.data,point?.head??0)
      dirty(false)
      updated(result)
    }catch(e){fail(formatError(e));saving(false)}
  }
  return <Modal title={point?'编辑知识点':'新增知识点'} close={cancel} wide>
    <form className="at-editor" onSubmit={submit}>
      <p className="at-location">{trail(section).map(n=>n.title).join(' / ')}</p>
      <fieldset disabled={busy}>
        <label>知识点名称<input autoFocus required maxLength={160} value={form.title} onChange={e=>change({title:e.target.value})}/></label>
        <label>简记 / 口诀<input required maxLength={300} placeholder="一句话记住要领" value={form.mnemonic} onChange={e=>change({mnemonic:e.target.value})}/></label>
        <label>详细解释<textarea aria-label="详细解释" rows={4} required maxLength={12000} placeholder="说明条件、原理和容易混淆之处，支持 Markdown 和数学公式" value={form.explanation} onChange={e=>change({explanation:e.target.value})}/></label>
        <label>例子（可选）<textarea aria-label="例子（可选）" rows={2} maxLength={5000} value={form.example??''} onChange={e=>change({example:e.target.value})}/></label>
        <label>讲解来源<input required maxLength={360} placeholder="例如「个人笔记」或讲义名称与页码" value={form.source} onChange={e=>change({source:e.target.value})}/></label>
        {form.references?.map((r,i)=><div key={r.id+'/'+r.position} className="at-subhead">
          <span>{locationOf(r,r.position)}</span>
          <button type="button" className="at-icon" aria-label="移除来源页段" onClick={()=>
            change({references:form.references!.length>1?form.references!.filter((_,j)=>i!==j):undefined})}><Trash2 size={16}/></button>
        </div>)}
        <div className="at-subhead"><h3>明确关系</h3>
          {form.links.length<Math.min(available.length,12)&&<button type="button" className="at-btn" onClick={()=>
            change({links:[...form.links,{type:'related',targetId:'',inferred:true,source:''}]})}><Plus size={15}/>添加关系</button>}
        </div>
        {!form.links.length&&<small>{available.length?'仅连接本科目已确认的知识点，前置表示应先学习所选知识点。':'本科目还没有其他已确认的知识点。'}</small>}
        {form.links.map((l,i)=><div key={i} className="at-link-edit">
          <div>
            <select aria-label="关系类型" value={l.type} onChange={e=>patch(i,{type:e.target.value as AtlasLink['type']})}>
              <option value="related">关联</option><option value="prerequisite">前置</option>
            </select>
            <select required aria-label="目标知识点" value={l.targetId} onChange={e=>patch(i,{targetId:e.target.value})}>
              <option value="">选择目标知识点</option>
              {available.filter(n=>!form.links.some((x,j)=>i!==j&&n.id===x.targetId)).map(n=>
                <option key={n.id} value={n.id}>{n.title} · {n.parent!.title}</option>)}
            </select>
            <button type="button" className="at-icon" aria-label="移除关系" onClick={()=>change({links:form.links.filter((_,j)=>i!==j)})}><Trash2 size={16}/></button>
          </div>
          <label className="at-check"><input type="checkbox" checked={l.inferred} onChange={e=>patch(i,{inferred:e.target.checked})}/>这条关系是推断</label>
          <input required maxLength={360} aria-label="关系依据" placeholder={l.inferred?'说明推断理由':'注明关系的资料来源或批注'} value={l.source} onChange={e=>patch(i,{source:e.target.value})}/>
        </div>)}
      </fieldset>
      {error&&<p role="alert">{error}</p>}
      <footer className="at-form-foot"><span>确认前保留原讲解</span>
        <button type="button" className="at-btn" disabled={busy} onClick={cancel}>取消</button>
        <button type="submit" className="at-btn fill" disabled={busy}>{busy?'保存中…':'保存草稿'}</button></footer>
    </form>
  </Modal>
}

function Versions({id,close,concepts}:{id:string,close:()=>void,concepts:Map<string,Branch>}){
  const [versions,set]=useState<AtlasRevision[]>([])
  const [before,page]=useState<number>()
  const [more,hasMore]=useState(true)
  const [error,fail]=useState('')
  const [busy,loading]=useState(true)
  useEffect(()=>{
    let live=true
    loading(true)
    historyOf(id,before).then(r=>{
      if(live){set(v=>[...v,...r.revisions]);hasMore(!!r.next)}
    }).catch(e=>{if(live)fail(formatError(e))}).finally(()=>{if(live)loading(false)})
    return ()=>{live=false}
  },[id,before])
  return <Modal title="版本记录" close={close}>
    <div className="at-history">
      {versions.map(r=><details key={r.version}>
        <summary>{release(r)}<small>{formatDate(r.createdAt)}</small></summary>
        <h3>{r.title}</h3>
        <Note content={r}/>
        <Provenance value={r}/>
        {r.links.map(l=><p key={l.targetId}>{l.type==='prerequisite'?'前置':'关联'}{l.inferred?' · 推断':''} · {concepts.get(l.targetId)?.title??l.targetId}　{l.source}</p>)}
      </details>)}
      {error?<p role="alert">{error}</p>:busy?<p>读取中…</p>:more&&<button className="at-btn" onClick={()=>page(versions.at(-1)?.version)}>较早版本</button>}
    </div>
  </Modal>
}
export default function Reader({node,concepts,relations,visit,updated,reload}:{node:Branch,reload:number,concepts:Map<string,Branch>,
  relations:Relation[],visit:(node:Branch)=>void,updated:Update}){
  const [point,set]=useState<AtlasPoint>()
  const [failure,fail]=useState('')
  const [retry,refresh]=useState(0)
  const [busy,work]=useState(false)
  const [editing,edit]=useState(false)
  const [history,showHistory]=useState(false)
  const [compare,pair]=useState(false)
  const [original,showOriginal]=useState(false)
  const [recall,hide]=useState(false)
  const [checked,check]=useState(false)
  const [dismissal,ask]=useState(false)
  const [journal,setJournal]=useState<LearningPage>()
  const [syncFailure,showError]=useState('')
  const [revision,reloadLog]=useState(0)
  const [skipLearning,skip]=useState(false)
  useLayoutEffect(()=>{
    let live=true
    check(false);skip(false);showError('');setJournal(undefined)
    readLearning(node.id).then(page=>{if(live)setJournal(page)})
      .catch(e=>{if(live)showError(formatError(e))})
    return ()=>{live=false}
  },[node.id,node.summary?.head,retry,reload,revision])
  useLayoutEffect(()=>{
    let live=true
    fail('');check(false);showOriginal(false);hide(false);set(undefined)
    detail(node.id).then(data=>{
      if(data.subjectId!==node.summary?.subjectId||data.sectionId!==node.parent?.id||data.chapterId!==node.parent.parent?.id)
        throw Error('知识点归属已变化，请刷新目录。')
      if(live)set(data)
    }).catch(e=>{if(live)fail(formatError(e))})
    return ()=>{live=false}
  },[node.id,node.summary?.head,retry])
  useEffect(()=>{
    if(!point)return
    // The app's hashchange handler first scrolls to the page top. Wait for actual lesson height.
    const timer=window.setTimeout(()=>{
      const el=document.querySelector<HTMLElement>('.at-side')
      if(!el)return
      if(matchMedia('(max-width: 900px)').matches){
        el.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
      }else el.scrollTop=Number(readPosition('scroll/'+node.path))||0
    },50)
    return ()=>clearTimeout(timer)
  },[node.path,point])
  const message=failure&&<p role="alert">{failure} <button className="at-btn" onClick={()=>refresh(v=>v+1)}>重新读取</button></p>
  if(!point)return <div className="at-reader">{message||<p>正在读取讲解…</p>}</div>
  const value=original?point:point.draft??point
  const pending=value.status==='draft'
  const section=node.parent!
  const others=[...new Set([...relations.filter(r=>r.link.type==='related').map(r=>r.node),
    ...relations.map(r=>r.node),...section.children])].filter(n=>n!==node&&n.summary?.confirmed)
  const related=pending?value.links.map(link=>({node:concepts.get(link.targetId),link,label:link.type==='prerequisite'?'前置':'关联',reverse:false})):relations
  async function decide(accept:boolean){
    if(!point||busy||!pending||(accept&&(!checked||!journal)))return
    work(true);fail('');ask(false)
    try{
      const result=accept?await confirm(point.id,point.head,journal!.revision,skipLearning):await dismiss(point.id,point.head)
      updated(result)
    }catch(e){fail(formatError(e))}finally{work(false)}
  }
  return <div className="at-reader">
    <div className="at-subhead">
      <span className={'at-eyebrow'+(pending?' pending':'')}><BadgeCheck size={16}/>{pending?'待核实':'已确认'} · v{value.version}</span>
      <button className="at-icon" title="返回小节" aria-label="返回小节" onClick={()=>visit(section)}><X size={18}/></button>
    </div>
    {point.draft&&<div className="at-revisions at-segment">
      <button aria-pressed={!original} onClick={()=>{showOriginal(false);hide(false)}}>待核实稿 v{point.draft.version}</button>
      <button aria-pressed={original} onClick={()=>{showOriginal(true);hide(false)}}>原讲解 v{point.version}</button>
    </div>}
    <div className="at-reading-title" data-depth="3" data-tint={node.index%6}>
      <Insignia title={value.title} index={node.index}/><h2>{value.title}</h2>
    </div>
    <div className="at-reading-tools">
      {!pending&&<button onClick={()=>hide(!recall)}>{recall?<Eye size={15}/>:<EyeOff size={15}/>}{recall?'展开解释':'先回忆'}</button>}
      {!pending&&!!others.length&&<button onClick={()=>pair(true)}><Columns2 size={15}/>对照</button>}
      {(!point.draft||!original)&&<button disabled={busy} onClick={()=>edit(true)}><PencilLine size={15}/>编辑</button>}
      <button onClick={()=>showHistory(true)}><History size={15}/>版本记录</button>
    </div>
    <Note content={value} recall={recall}/>
    {recall?<button className="at-btn reveal" onClick={()=>hide(false)}>回忆完了，查看解释和例子</button>:<>
      <Provenance value={value}/>
      {message}
      {syncFailure&&<p role="alert">{syncFailure} <button className="at-btn" onClick={()=>reloadLog(v=>v+1)}>重读学习记录</button></p>}
      {!journal&&!syncFailure&&<p role="status">正在核对学习记录…</p>}
      {pending&&journal?.staged&&<PendingLesson entry={journal.staged} skip={skipLearning} change={v=>{skip(v);check(false)}}/>}
      {pending&&<div className="at-review">
        <p>核对正文、来源和下方关系后，再确认收录。{point.draft?'图中仍展示原讲解的关系。':''}</p>
        <label className="at-check"><input type="checkbox" disabled={!journal||busy} checked={checked} onChange={e=>check(e.target.checked)}/>我已核对这份草稿</label>
        <div><button className="at-btn" disabled={busy} onClick={()=>ask(true)}>退回草稿</button>
          <button className="at-btn fill" disabled={busy||!checked||!journal} onClick={()=>void decide(true)}>确认收录</button></div>
      </div>}
      {!pending&&journal&&<LearningCard point={point} page={journal} refresh={()=>reloadLog(v=>v+1)}/>}
      {!!related.length&&<section className="at-relations"><h3><Link2 size={16}/>{pending?'拟添加的关系':'知识关系'}</h3>
        {related.map(({node:target,link,label,reverse},i)=>
          <button key={i} disabled={!target} onClick={()=>target&&visit(target)}
            aria-label={label+(link.inferred?' · 推断':'')+' · '+(target?.title??'目录项不可用')} aria-describedby={'at-evidence-'+i}>
            <span data-kind={link.type}>{label}{link.inferred?' · 推断':''}</span>
            <strong>{target?.title??'目录项不可用'}</strong><ChevronRight size={16}/>
            <small id={'at-evidence-'+i}>{target&&target.parent!==section?'跨节 · '+target.parent!.title+' · ':''}{reverse?'来自对方讲解 · ':''}{link.source}</small>
          </button>)}
      </section>}
    </>}
    {section.children.length>1&&<div className="at-neighbors">
      <h3><BookMarked size={16}/>同节阅读</h3>
      {section.children.filter(n=>n!==node).map(n=><button key={n.id} onClick={()=>visit(n)}>{n.title}</button>)}
    </div>}
    {editing&&<ConceptEditor {...{point,section,concepts}} close={()=>edit(false)} updated={p=>{edit(false);updated(p)}}/>}
    {history&&<Versions id={point.id} concepts={concepts} close={()=>showHistory(false)}/>}
    {compare&&others.length>0&&<Comparison current={point} others={others} relations={relations} close={()=>pair(false)}/>}
    {dismissal&&<Modal title="退回草稿" close={()=>ask(false)}>
      <p>退回后，这份草稿不会用于学习。{journal?.staged?'随稿提交的学习记录也不会生效。':''}{point.draft?'原讲解将继续保留。':'此知识点会从目录中隐藏。'}</p>
      <button className="at-btn" onClick={()=>ask(false)}>取消</button> <button className="at-btn fill" onClick={()=>void decide(false)}>确认退回</button>
    </Modal>}
  </div>
}
