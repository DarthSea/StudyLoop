import { useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { ArrowDown, ArrowUp, Check, FileImage, ImagePlus, RotateCw, Trash2, X, ZoomIn } from 'lucide-react'
import { micromark } from 'micromark'
import { gfm, gfmHtml } from 'micromark-extension-gfm'
import { math, mathHtml } from 'micromark-extension-math'
import 'katex/dist/katex.min.css'
import { formatError, id, names, optionsFor, type ImageRef, type Question } from './model'
import { getImages, readPicture } from './storage'

// micromark treats text after an opening $$ as metadata and expects a bare
// closing fence. Keep both ends of a compact matrix in the formula instead.
function displayMath(source: string) {
  if (!source.includes('$$')) return source
  const lines = source.split(/\r\n?|\n/)
  let code = ''
  let start = -1
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (code) {
      if (fence?.startsWith(code) && line.trim() === fence) code = ''
      continue
    }
    if (fence) { code = fence; start = -1; continue }
    if (start < 0) {
      if (!/^ {0,3}\$\$(?!\$)/.test(line)) continue
      start = i
    }
    const body = start === i ? line.trimStart().slice(2) : line
    const end = body.indexOf('$$')
    if (end < 0) continue
    // Leave inline pairs mixed with prose to micromark's text parser.
    if (!body.slice(end + 2).trim()) {
      if (start === i) lines[i] = '$$\n' + body.slice(0, end) + '\n$$'
      else {
        const first = lines[start].trimStart().slice(2)
        if (first.trim()) lines[start] = '$$\n' + first
        if (body.slice(0, end).trim()) lines[i] = body.slice(0, end) + '\n$$'
      }
    }
    start = -1
  }
  return lines.join('\n')
}

export function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const content = useMemo(() => {
    try {
      return micromark(displayMath(text), {
        extensions: [gfm(), math()],
        htmlExtensions: [gfmHtml(), mathHtml({ trust: false, strict: 'ignore', throwOnError: false, maxExpand: 300, maxSize: 30 })],
      }).replace(/<img\b[^>]*>/gi, '<span class="image-notice">[题目图片请通过内嵌附件导入]</span>')
    } catch {
      // A broken expression must never unmount the answer form. React escapes the source.
      return null
    }
  }, [text])
  if (content === null) return <div className={'markdown markdown-source ' + className}>{text}</div>
  return <div className={`markdown ${className}`} dangerouslySetInnerHTML={{ __html: content }} />
}

import {locationOf} from './learning/material'
export function QuestionBody({ q }: { q: Question }) {
  return <>
    <Markdown text={q.prompt} />
    {q.citations?.map((c,i)=><small className="meta question-citation" key={i}>{c.type} · {import.meta.env.MODE==='hosted'?
      <a href={'#materials/'+c.id+'/'+c.position} target="_blank" rel="noopener noreferrer">{locationOf(c,c.position)}</a>:locationOf(c,c.position)}</small>)}
    {q.graph && <Graph graph={q.graph} />}
    {q.media.map((img, i) => <figure className="question-media" key={i}><img alt={img.alt} src={img.dataUrl} /><figcaption>{img.alt}</figcaption></figure>)}
  </>
}

export function QuestionPreview({ questions }: { questions: Question[] }) {
  return <>{questions.map((q, i) => <details className="preview-question" key={q.id} open={i === 0}>
    <summary>第 {i + 1} 题 · {names[q.type]} · {q.points} 分</summary><QuestionBody q={q} />
    {optionsFor(q).map(o => <div className="inline-md" key={o.id}>{o.id}. <Markdown text={o.text} /></div>)}
    {q.parts.map(p => <div className="part" key={p.id}><strong>{p.id} · {p.points} 分</strong><Markdown text={p.prompt} /></div>)}
    {(q.answer || q.rubric) && <details><summary>查看参考答案与评分标准</summary><Markdown text={q.answer} /><Markdown text={q.rubric} /></details>}
  </details>)}</>
}

function Graph({ graph }: { graph: NonNullable<Question['graph']> }) {
  const svgId = useId()
  const pos = (x: number, y: number) => [22 + x * 4.36, 22 + y * 2.06] as const
  return <figure className="graph">
    <svg viewBox="0 0 480 250" role="img" aria-label={graph.caption ?? '题目图形'}>
      <defs><marker id={svgId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" /></marker></defs>
      {graph.edges.map((edge, i) => {
        const a = graph.nodes.find(node => node.id === edge.from)!
        const b = graph.nodes.find(node => node.id === edge.to)!
        const [x, y] = pos(a.x, a.y)
        const [targetX, targetY] = pos(b.x, b.y)
        const arrow = edge.directed ? `url(#${svgId})` : undefined
        const same = graph.edges.filter(e => e.from === edge.from && e.to === edge.to || e.to === edge.from && e.from === edge.to)
        const loop = a.id === b.id
        const [dx, dy] = [targetX - x, targetY - y]
        const dist = Math.hypot(dx, dy) || 1
        const direction = a.id <= b.id ? 1 : -1
        const offset = (same.indexOf(edge) - (same.length - 1) / 2) * 24 * direction
        const cx = (x + targetX) / 2 - dy / dist * offset
        const cy = (y + targetY) / 2 + dx / dist * offset
        const last = Math.hypot(cx - targetX, cy - targetY) || 1
        const radius = 15 + same.indexOf(edge) * 7
        return <g key={i}>
          <path d={loop ? `M ${x - 9} ${y - 10} C ${x - radius * 2} ${y - radius * 3}, ${x + radius * 2} ${y - radius * 3}, ${x + 9} ${y - 10}` : `M ${x} ${y} Q ${cx} ${cy} ${targetX + (cx - targetX) / last * 15} ${targetY + (cy - targetY) / last * 15}`}
            fill="none" stroke="currentColor" strokeWidth="2" markerEnd={arrow} />
          {edge.label && <text x={loop ? x : cx} y={loop ? y - radius * 2 : cy - 7} textAnchor="middle">{edge.label}</text>}
        </g>
      })}
      {graph.nodes.map(node => {
        const [x, y] = pos(node.x, node.y)
        return <g key={node.id}><circle cx={x} cy={y} r="14" /><text x={x} y={y} textAnchor="middle" dominantBaseline="central">{node.label}</text></g>
      })}
    </svg>
    {graph.caption && <figcaption>{graph.caption}</figcaption>}
  </figure>
}

export function Notice({ message, kind = 'info' }: { message?: string; kind?: 'info' | 'error' | 'success' }) {
  return message ? <div role={kind === 'error' ? 'alert' : 'status'} className={`notice ${kind}`}>{message}</div> : null
}

export function Empty({ icon, title, text, children }: { icon?: ReactNode; title: string; text?: string; children?: ReactNode }) {
  return <div className="empty"><div className="empty-icon">{icon ?? <FileImage size={22} />}</div><strong>{title}</strong>{text && <p>{text}</p>}{children}</div>
}

export function Modal({ title, close, children, wide = false }: { title: string; close: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog=ref.current, opener=document.activeElement
    dialog?.showModal()
    return () => {
      if (dialog?.open) dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({preventScroll:true})
    }
  }, [])
  return <dialog ref={ref} aria-label={title} className={wide ? 'modal wide' : 'modal'} onCancel={e => { e.preventDefault(); close() }} onClick={e => { if (e.target === ref.current) close() }}>
    <div className="modal-header"><h2>{title}</h2><button type="button" className="icon" onClick={close} aria-label="关闭"><X size={20} /></button></div>
    <div className="modal-body">{children}</div>
  </dialog>
}

type EditorProps = {
  label: string; value: string; change: (text: string,editedAt: number) => void | Promise<void>; disabled?: boolean; help?: string; deadline?: string
  draftKey?: string; onBusy?: (delta: number) => void; onFiles?: (files: File[]) => void
}
// Keep IME candidates inside the textarea. Batch durable writes, flush synchronously on navigation.
export function Editor({ label, value, change, disabled, help, draftKey, onBusy, onFiles, deadline }: EditorProps) {
  const [preview, setPreview] = useState(false)
  const [local,setLocal] = useState(value)
  const ref = useRef<HTMLTextAreaElement>(null)
  const last = useRef({ change, onBusy })
  last.current = { change, onBusy }
  const draft = useRef({ dirty:false, composing:false, text:value, timer:0, version:0, saving:0, editedAt:0, firstEdit:0, mounted:false })
  const key = draftKey ? 'studyloop-unsaved:' + draftKey : ''
  function buffer() {
    if (!key || (!draft.current.dirty && !draft.current.saving)) return
    try { sessionStorage.setItem(key,draft.current.text) } catch { /* IndexedDB remains authoritative. */ }
  }
  function flush() {
    const d = draft.current
    clearTimeout(d.timer)
    if (!d.dirty) return
    const version = d.version
    buffer()
    d.dirty=false
    d.saving++
    last.current.onBusy?.(-1)
    void Promise.resolve(last.current.change(d.text,d.editedAt)).then(() => {
      if (d.version === version && key) {
        try { if (sessionStorage.getItem(key) === d.text) sessionStorage.removeItem(key) } catch { /* optional */ }
      }
    }).catch(() => {
      if (d.version === version && !d.dirty) {
        d.dirty=true; if (d.mounted) last.current.onBusy?.(1); buffer()
      }
    }).finally(() => { d.saving-- })
  }
  function input(text:string, composing=false) {
    const editedAt=Date.now()
    if (deadline && editedAt >= Date.parse(deadline)) return
    if (!draftKey) { void change(text,editedAt); return }
    const d=draft.current
    setLocal(text)
    if (!d.dirty) { d.firstEdit=editedAt;d.dirty=true; last.current.onBusy?.(1) }
    d.editedAt=editedAt
    d.text=text; d.version++
    clearTimeout(d.timer)
    if (!composing) d.timer = window.setTimeout(flush,Math.max(0,Math.min(200,2000-(editedAt-d.firstEdit))))
  }
  // Restore the last buffered edit before the textarea is first painted after a reload.
  useLayoutEffect(()=>{
    if (!key) return
    const d=draft.current
    d.mounted=true
    try {
      const text = sessionStorage.getItem(key)
      if (text !== null && text !== value) input(text)
      else if (text !== null) sessionStorage.removeItem(key)
    } catch { /* optional */ }
    const leave=()=>{ buffer(); flush() }
    const hide=()=>{ if (document.hidden) leave() }
    window.addEventListener('pagehide',leave)
    window.addEventListener('studyloop-flush',leave)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      d.mounted=false
      window.removeEventListener('pagehide',leave)
      window.removeEventListener('studyloop-flush',leave)
      document.removeEventListener('visibilitychange',hide)
      if (d.dirty) leave()
    }
  },[key])
  useEffect(()=>{
    const d=draft.current
    if (key && !d.dirty && !d.saving && !d.composing && value!==d.text) { d.text=value; setLocal(value) }
  },[value,key])
  const visible = key ? local : value
  useEffect(() => {
    const field = ref.current
    if (field && !key) { field.style.height = 'auto'; field.style.height = field.scrollHeight + 4 + 'px' }
  }, [visible, preview, key])
  return <div className="editor">
    <div className="toolbar"><strong>{label}</strong><button type="button" className="btn small" aria-pressed={preview} onClick={() => {flush();setPreview(!preview)}}>{preview ? '继续编辑' : '公式预览'}</button></div>
    {preview ? <div className="editor-preview"><Markdown text={visible || '尚未填写。'} /></div> : <textarea ref={ref} aria-label={label} value={visible}
      onBlur={flush} onCompositionStart={()=>{draft.current.composing=true;clearTimeout(draft.current.timer)}}
      onCompositionEnd={e=>{draft.current.composing=false;if (key) input(e.currentTarget.value)}}
      onPaste={e=>{if (onFiles && e.clipboardData.files.length) {e.preventDefault();flush();onFiles([...e.clipboardData.files])}}}
      onDrop={e=>{if (onFiles && e.dataTransfer.files.length) {e.preventDefault();flush();onFiles([...e.dataTransfer.files])}}}
      onChange={e => input(e.target.value,draft.current.composing)} disabled={disabled} maxLength={300000} rows={4} placeholder={help ?? '输入答案或推导过程。支持 Markdown 与 $LaTeX$。'} />}
  </div>
}

export type NewImage = ImageRef & { dataUrl: string }
export function usePictures(images: ImageRef[], draft?: Map<string, string>) {
  const [src, setSrc] = useState<Map<string, string>>(new Map())
  const keys = images.map(img => img.id).join(',')
  useEffect(() => {
    let active = true
    if (keys) getImages(keys.split(',')).then(data => { if (active) setSrc(data) }).catch(() => { if (active) setSrc(new Map()) })
    else setSrc(new Map())
    return () => { active = false }
  }, [keys])
  return (img: ImageRef) => draft?.get(img.id) ?? src.get(img.id)
}

export type ImageHandle = { ingest: (files: File[]) => Promise<void> }
export function ImageGallery({ images, draft, change, add, label = '手写图片', receiver, onBusy }: { receiver?:Ref<ImageHandle>; onBusy?:(delta:number)=>void; images: ImageRef[]; draft?: Map<string, string>; change?: (images: ImageRef[]) => void; add?: (images: NewImage[]) => void | Promise<void>; label?: string }) {
  const source = usePictures(images, draft)
  const [zoom, setZoom] = useState<ImageRef>()
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useImperativeHandle(receiver,()=>({ingest}))
  async function ingest(files: File[]) {
    if (!add || !files.length || busy) return
    setFailure('')
    if (files.length + images.length > 30) { setFailure('每个作答区域最多上传 30 张图片。'); return }
    setBusy(true)
    onBusy?.(1)
    try {
      const data: NewImage[] = []
      for (const file of files) data.push({ id:id(), name:(file.name || '手写图片').slice(0,160),rotation:0,dataUrl:await readPicture(file) })
      await add(data)
    } catch (error) { setFailure(formatError(error)) }
    finally { onBusy?.(-1); setBusy(false); if (field.current) field.current.value = '' }
  }
  function move(from: number, offset: number) {
    const next = [...images]
    const [item] = next.splice(from, 1)
    next.splice(from + offset, 0, item)
    change?.(next)
  }
  return <div className="image-gallery" aria-label={label}>
    {add && <div className="dropzone" tabIndex={0} aria-label={`粘贴或拖入${label}`}
      onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void ingest([...e.dataTransfer.files]) }}
      onPaste={e => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void ingest(files) } }}>
      <input ref={field} type="file" className="sr-only" aria-label={`上传${label}`} multiple accept="image/png,image/jpeg,image/webp,image/gif,image/avif" onChange={e => void ingest([...(e.target.files ?? [])])} />
      <ImagePlus size={20} />
      <div><button type="button" className="text-button" disabled={busy} onClick={() => field.current?.click()}>{busy ? '读取图片…' : receiver && label!=='订正图片' ? '上传手写答案' : '上传'+label}</button><small>也可拖入图片，或在此处粘贴截图</small></div>
    </div>}
    <Notice message={failure} kind="error" />
    {!!images.length && <div className="thumbs">{images.map((img, i) => <div className="thumb" key={img.id}>
      <button type="button" className="thumb-image" onClick={() => setZoom(img)} aria-label={`预览 ${img.name}`}>
        {source(img) ? <img src={source(img)} alt={img.name} style={{ transform: `rotate(${img.rotation}deg)` }} /> : <FileImage size={20} />}
        <ZoomIn size={16} className="zoom-icon" />
      </button>
      <small title={img.name}>{img.name}</small>
      {change && <div className="thumb-actions">
        <button type="button" className="icon" disabled={!i} onClick={() => move(i, -1)} aria-label="前移图片"><ArrowUp size={14} /></button>
        <button type="button" className="icon" disabled={i === images.length - 1} onClick={() => move(i, 1)} aria-label="后移图片"><ArrowDown size={14} /></button>
        <button type="button" className="icon" onClick={() => change(images.map(x => x.id === img.id ? { ...x, rotation: ((x.rotation + 90) % 360) as ImageRef['rotation'] } : x))} aria-label="旋转图片"><RotateCw size={14} /></button>
        <button type="button" className="icon danger-text" onClick={() => change(images.filter(x => x.id !== img.id))} aria-label="删除图片"><Trash2 size={14} /></button>
      </div>}
    </div>)}</div>}
    {zoom && <Modal title={zoom.name} close={() => setZoom(undefined)} wide><div className="full-image"><img src={source(zoom)} alt={zoom.name} style={{ transform: `rotate(${zoom.rotation}deg)` }} /></div></Modal>}
  </div>
}

export function Badge({ children, tone = '' }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone}`}>{children}</span>
}
export function CheckLabel({ children, shown }: { children: ReactNode; shown: boolean }) {
  return <span className={shown ? 'complete' : 'muted'}>{shown && <Check size={15} />} {children}</span>
}
