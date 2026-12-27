import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, FileText, RefreshCw } from 'lucide-react'
import { z } from 'zod'
import { useApp, type Apply } from './context'
import { downloadJSON } from './export'
import { formatDate, formatError, installQuestionSets, questionSetSchema, sameRecord, snapshotOf, type QuestionSet, type State } from './model'
import { account, loadState } from './storage'
import { DesktopPanel, type useDesktop } from './desktop'
import { Badge, Empty, Notice } from './ui'
import { sourceSchema, type ChatSource } from './model'

import { onSite } from './reviewProtocol'
export const hosted = onSite
const scope = z.object({ id: z.string(), name: z.string() })
const metadata = z.object({
  source: sourceSchema.optional(),
  sequence: z.number().int().positive(), examId: z.string(), title: z.string(),
  importedAt: z.iso.datetime(), subject: scope, chapter: scope, section: scope,
})
const importRecord = metadata.extend({ set: questionSetSchema })
const schema = z.object({ rows: z.array(importRecord), more: z.boolean() })
const listSchema = z.object({ rows: z.array(metadata) })
const endpoint = '/api/studyloop/imports'

async function get<T>(path: string, validator: z.ZodType<T>) {
  const res = await fetch(path, { cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'application/json', 'X-StudyLoop-Account':account } })
  if (!res.ok) {
    const error = await res.json().catch(() => null) as { error?: unknown } | null
    throw new Error(typeof error?.error === 'string' ? error.error : `题库请求出错（${res.status}）。`)
  }
  return validator.parse(await res.json())
}

function mergeOne(draft: State, set: QuestionSet, source?: ChatSource) {
  const old = draft.papers.find(paper => paper.id === set.exam.id)
  const next = old && sameRecord(snapshotOf(draft, old), set) ? draft : installQuestionSets(draft, [set])
  return { ...next, papers: next.papers.map(p => p.id === set.exam.id
    ? { ...p, chatSource: { bound: false, ...source, cloud: true } } : p) }
}

function mergePage(draft: State, rows: z.output<typeof importRecord>[]) {
  let next = draft
  let cursor = draft.cloudImport?.cursor ?? 0
  let sourceCursor = draft.cloudImport?.sourceCursor ?? 0
  const conflicts = { ...draft.cloudImport?.conflicts }
  for (const row of rows) {
    if (row.sequence <= sourceCursor) continue
    sourceCursor = row.sequence
    // Mark an old import only after comparing its complete, unmodified snapshot.
    // Do not reinstall deleted papers, rebind manual imports or change past answers.
    if (row.sequence <= cursor) {
      const local = next.papers.find(p => p.id === row.examId)
      if (local && !local.chatSource && !conflicts[row.sequence] && sameRecord(snapshotOf(next,local),row.set)) {
        const source = { bound:false, ...row.source, cloud:true }
        next = { ...next,
          papers:next.papers.map(p => p === local ? {...p,chatSource:source} : p),
          attempts:next.attempts.map(a => a.examId===local.id && !a.submittedAt && !a.chatSource && sameRecord(a.snapshot,row.set)
            ? {...a,chatSource:source} : a),
        }
      }
      continue
    }
    try { next = mergeOne(next, row.set, row.source) }
    catch (error) { conflicts[row.sequence] = formatError(error) }
    cursor = row.sequence
  }
  return { ...next, cloudImport: { cursor, sourceCursor, conflicts } }
}

type SyncStatus = { busy: boolean; failure: string; updated: string }

export function useCloudSync(ready: boolean, apply: Apply) {
  const active = useRef(false)
  const [status, setStatus] = useState<SyncStatus>({ busy: false, failure: '', updated: '' })
  const sync = useCallback(async () => {
    if (!hosted || !ready || active.current) return
    active.current = true
    setStatus(s => ({ ...s, busy: true, failure: '' }))
    try {
      let cursor = (await loadState(false)).cloudImport?.sourceCursor ?? 0
      for (let page = 0; page < 15; page++) {
        const data = await get(`${endpoint}?after=${cursor}`, schema)
        if (data.rows.length) {
          const merged = await apply(draft => mergePage(draft, data.rows))
          cursor = merged.cloudImport!.sourceCursor!
        }
        if (!data.more || !data.rows.length) break
      }
      setStatus({ busy: false, failure: '', updated: new Date().toISOString() })
    } catch (error) {
      setStatus(s => ({ ...s, busy: false, failure: formatError(error) }))
    } finally { active.current = false }
  }, [apply, ready])
  useEffect(() => {
    if (!hosted || !ready) return
    const onActive = () => { if (!document.hidden) void sync() }
    onActive()
    window.addEventListener('focus', onActive)
    document.addEventListener('visibilitychange', onActive)
    const timer = window.setInterval(onActive, 24000)
    return () => {
      window.removeEventListener('focus', onActive)
      document.removeEventListener('visibilitychange', onActive)
      clearInterval(timer)
    }
  }, [ready, sync])
  return { status, sync }
}

export function ChatImports({ status, sync, desktop }: ReturnType<typeof useCloudSync> & {desktop:ReturnType<typeof useDesktop>}) {
  const { state, apply, go, toast } = useApp()
  const [rows, setRows] = useState<z.output<typeof metadata>[]>([])
  const [failure, setFailure] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    setLoading(true)
    void get(endpoint, listSchema).then(result => {
      if (active) { setRows(result.rows); setFailure('') }
    }).catch(error => { if (active) setFailure(formatError(error)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [status.updated])
  async function downloadSet(sequence: number) {
    try {
      const record = await get(`${endpoint}/${sequence}`, importRecord)
      downloadJSON(record.title + '.json', record.set)
    } catch (error) { toast(formatError(error), true) }
  }
  async function retry(sequence: number) {
    try {
      const record = await get(`${endpoint}/${sequence}`, importRecord)
      await apply(draft => {
        const next = mergeOne(draft, record.set, record.source)
        const current = next.cloudImport ?? { cursor: 0, conflicts: {} }
        const conflicts = { ...current.conflicts }
        delete conflicts[sequence]
        return { ...next, cloudImport: { ...current, conflicts } }
      })
      toast('已导入，试卷可以在题库中打开。')
    } catch (error) { toast(formatError(error), true) }
  }
  const conflicts = state.cloudImport?.conflicts ?? {}
  const oldConflictIds = Object.keys(conflicts).filter(sequence => !rows.some(row => String(row.sequence) === sequence))
  return <>
    <div className="page-title">
      <div><span className="section-index">STUDYLOOP　/　CHAT</span><h1>聊天导入</h1><p>在聊天里使用 StudyLoop 保存试卷，网页会自动接收新题。</p></div>
      <button className="btn primary" onClick={() => void sync()} disabled={status.busy}><RefreshCw size={17} />{status.busy ? '正在同步' : '立即同步'}</button>
    </div>
    <DesktopPanel desktop={desktop}/>
    <section className="card flow">
      <div className="section-head"><div><h2>从聊天保存的试卷</h2><p className="meta">{status.updated ? `上次同步 ${formatDate(status.updated)}` : '正在连接云端题库'}</p></div></div>
      <Notice message={status.failure || failure} kind="error" />
      {!rows.length && !loading && !failure && <Empty title="暂无聊天导入记录" icon={<FileText size={22} />} text="在支持插件的聊天里选择 @StudyLoop，要求模型生成并保存试卷。" />}
      {rows.map(row => {
        const paper = state.papers.find(p => p.id === row.examId)
        const conflict = conflicts[row.sequence]
        return <div className="paper-row" key={row.sequence}>
          <div className="paper-icon"><FileText size={17} /></div>
          <div className="paper-description"><strong>{row.title}</strong><div className="meta">{row.subject.name} / {row.section.name} · {formatDate(row.importedAt)}</div>{conflict && <Notice message={conflict} kind="error" />}</div>
          <Badge tone={conflict ? 'rose' : paper ? 'teal' : ''}>{conflict ? '待处理' : paper ? '可作答' : '已存云端'}</Badge>
          <button className="btn small" onClick={() => void downloadSet(row.sequence)}><Download size={15} />下载 JSON</button>
          {conflict ? <button className="btn small" onClick={() => void retry(row.sequence)}>重试入库</button> :
            paper ? <button className="btn small" onClick={() => go(`library/${paper.subjectId}?paper=${paper.id}`)}>打开试卷</button> :
              row.sequence > (state.cloudImport?.cursor ?? 0) ? null :
                <button className="btn small" onClick={() => void retry(row.sequence)}>重新取回</button>}
        </div>
      })}
      {oldConflictIds.map(sequence => <div className="paper-row" key={sequence}>
        <div className="paper-description"><strong>导入记录 {sequence}</strong><Notice message={conflicts[sequence]} kind="error" /></div>
        <button className="btn small" onClick={() => void downloadSet(Number(sequence))}><Download size={15} />下载 JSON</button>
        <button className="btn small" onClick={() => void retry(Number(sequence))}>重试入库</button>
      </div>)}
    </section>
  </>
}
