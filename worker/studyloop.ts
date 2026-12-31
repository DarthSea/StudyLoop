import { z } from 'zod'
import { chatUrl } from '../src/model'
import { openPanel, originInfo, panelMeta, panelUri, panelVersion, readSubmission, RequestError, reviewTools, saveReview, sessionRef, workspace } from './review'
import { formatError, installQuestionSets, maxScore, questionSetSchema, sameRecord, type QuestionSet } from '../src/model'
import { seed } from '../src/seed'
import {taskTools,taskTool,tasksApi,progress} from './tasks'
import {materialTools,materialTool,materialsApi,upload,verifyCitations,type PrivateFiles} from './materials'
import {handoffTool,getHandoff,handoffApi} from './handoff'
import {atlasApi,atlasTool,atlasTools} from './atlas'
import {lessonInstructions,lessonTool,lessonTools} from './lesson'
import {aiApi,readAiJson} from './ai'

interface Statement {
  bind(...parameters: (string | number | null)[]): Statement
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
}
export interface Environment { DB: { prepare(query: string): Statement; batch<T>(statements:Statement[]):Promise<{results:T[]}[]> }; BUCKET?:PrivateFiles;
  // Only the isolated scan preview provides this offline PDF verifier.
  verifyScanPdf?:(bytes:Uint8Array,count:number,expected:string[]|number)=>Promise<boolean>
  STUDYLOOP_SITE_URL?: string
  DEEPSEEK_API_KEY?: string
  DEEPSEEK_BASE_URL?: string
  DEEPSEEK_MODEL?: string
  STUDYLOOP_ALLOW_LOCAL_AI?: string
  aiFetch?: typeof fetch }
type StoredImport = {
  sequence: number; exam_id: string; title: string; subject_id: string; subject_name: string
  chapter_id: string; chapter_name: string; section_id: string; section_name: string
  imported_at: string; payload: string; source_session: string | null; source_url: string | null
}

const platformProtocol = '2026-07-28'
const legacyProtocol = '2025-11-25'
const seedState = seed()
const maxBytes = 900_000
const rpcBytes = 1_800_000
const pageSize = 8
const columns = 'sequence, exam_id, title, subject_id, subject_name, chapter_id, chapter_name, section_id, section_name, imported_at, source_session, source_url'
const jsonHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }



const listTool = {
  name: 'list_studyloop_catalog',
  title: '查询 StudyLoop 题库目录',
  description: '查询当前用户的科目、章节、小节 ID 和最近入库试卷。出题前调用本工具，复用已有 ID 和名称。用户提出新的目录时可以创建。学新课、复习知识点或检查图谱同步请用 start_studyloop_lesson。',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
}
const importTool = {
  name: 'import_question_set',
  title: '将试卷导入 StudyLoop',
  _meta: panelMeta,
  description: '当用户明确要求保存试卷时，写入一份完整 QuestionSet v1。先查目录并复用已有名称和 ID；每题须自包含。使用资料库时，每题 citations 填入 read_studyloop_material 返回的对应 citationOptions 对象数组，标清原题或 AI 改编。不同试卷使用不同 ID，重复发送相同试卷只返回已有记录。自动记录宿主提供的来源会话。只有用户明确提供原聊天 URL 时才传 sourceChatUrl，禁止猜测。返回答题面板和原站链接。',
  inputSchema: {
    type: 'object',
    properties: { sourceChatUrl: z.toJSONSchema(chatUrl), questionSet: z.toJSONSchema(questionSetSchema, { io: 'input', unrepresentable: 'any' }) },
    required: ['questionSet'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

async function readJson(request: Request) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    throw new RequestError('请求内容须为 application/json。', 415)
  }
  const oversized = () => new RequestError('请求过大，请缩小图片或使用文件导出。', 413)
  if (Number(request.headers.get('Content-Length')) > rpcBytes) throw oversized()
  const reader = request.body?.getReader()
  if (!reader) throw new RequestError('缺少 JSON 请求。')
  const decoder = new TextDecoder()
  let bytes = 0
  let body = ''
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > maxBytes) { await reader.cancel(); throw oversized() }
      body += decoder.decode(chunk.value, { stream: true })
    }
  } finally { reader.releaseLock() }
  try { return JSON.parse(body + decoder.decode()) as unknown }
  catch { throw new RequestError('JSON 格式无效。') }
}

function owner(request: Request) {
  const user = request.headers.get('oai-authenticated-user-id')
  if (!user?.trim()) throw new RequestError('请先使用 ChatGPT 登录 StudyLoop，并连接插件。', 401)
  return user
}

function sequenceNumber(value: string | null) {
  if (value === null) return 0
  const n = Number(value)
  if (!/^\d{1,16}$/.test(value) || !Number.isSafeInteger(n)) throw new RequestError('导入记录编号无效。')
  return n
}

function receipt(row: Omit<StoredImport, 'payload'>) {
  return {
    source: originInfo(row), sequence: row.sequence, examId: row.exam_id, title: row.title, importedAt: row.imported_at,
    subject: { id: row.subject_id, name: row.subject_name },
    chapter: { id: row.chapter_id, name: row.chapter_name },
    section: { id: row.section_id, name: row.section_name },
  }
}

function examResult(row: Omit<StoredImport, 'payload'>, set: QuestionSet, duplicate: boolean) {
  return { ...receipt(row), duplicate, questions: set.exam.questions.length, maxScore: maxScore(set),
    path: `/#library/${set.subject.id}?paper=${set.exam.id}` }
}

async function importQuestionSet(db: Environment['DB'], user: string, input: unknown, sourceSession: string | null, sourceUrl?: string) {
  const set = questionSetSchema.parse(input)
  const { subject, chapter, section, exam } = set
  installQuestionSets(seedState, [set])
  const payload = JSON.stringify(set)
  const references=exam.questions.flatMap(q=>q.citations??[])
  if(references.length){
    // Existing snapshots remain usable, including retries after a source file has been removed.
    const old=await db.prepare(`SELECT ${columns},payload FROM studyloop_imports WHERE owner_id=? AND exam_id=?`).bind(user,exam.id).first<StoredImport>()
    if(old&&sameRecord(JSON.parse(old.payload),set))return examResult(old,set,true)
    await verifyCitations(db,user,references)
  }
  if (new TextEncoder().encode(payload).byteLength > maxBytes) throw new RequestError('试卷超过 900 KB。请缩小题图或分卷。', 413)
  let row
  try {
    row = await db.prepare(`
      INSERT INTO studyloop_imports (
        owner_id, exam_id, title, subject_id, subject_name, chapter_id, chapter_name, section_id, section_name, imported_at, payload, source_session, source_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner_id, exam_id) DO NOTHING
      RETURNING ${columns}
    `).bind(user, exam.id, exam.title, subject.id, subject.name, chapter.id, chapter.name, section.id, section.name, new Date().toISOString(), payload, sourceSession, sourceUrl ?? null).first<Omit<StoredImport, 'payload'>>()
  } catch (error) {
    if (error instanceof Error && error.message.includes('studyloop_scope_conflict')) {
      throw new RequestError('科目、章节或小节 ID 与已有条目的名称或归属不同。请重新查询题库目录。', 409)
    }
    throw error
  }
  if (row) return examResult(row, set, false)
  const old = await db.prepare(`SELECT ${columns}, payload FROM studyloop_imports WHERE owner_id = ? AND exam_id = ?`)
    .bind(user, exam.id).first<StoredImport>()
  if (!old || !sameRecord(JSON.parse(old.payload), set)) throw new RequestError('试卷 ID 已存在且内容不同。请换一个新的试卷 ID。', 409)
  return examResult(old, set, true)
}

async function catalog(db: Environment['DB'], user: string) {
  const [subjects, chapters, sections, recent] = await Promise.all([
    db.prepare('SELECT DISTINCT subject_id AS id, subject_name AS name FROM studyloop_imports WHERE owner_id = ? ORDER BY name LIMIT 300')
      .bind(user).all<{ id: string; name: string }>(),
    db.prepare('SELECT DISTINCT chapter_id AS id, chapter_name AS name, subject_id AS subjectId FROM studyloop_imports WHERE owner_id = ? ORDER BY name LIMIT 300')
      .bind(user).all<{ id: string; name: string; subjectId: string }>(),
    db.prepare('SELECT DISTINCT section_id AS id, section_name AS name, chapter_id AS chapterId FROM studyloop_imports WHERE owner_id = ? ORDER BY name LIMIT 500')
      .bind(user).all<{ id: string; name: string; chapterId: string }>(),
    db.prepare(`SELECT ${columns} FROM studyloop_imports WHERE owner_id = ? ORDER BY sequence DESC LIMIT 12`)
      .bind(user).all<Omit<StoredImport, 'payload'>>(),
  ])
  const merge = <T extends { id: string }>(base: T[], additions: T[]) => [...new Map([...base, ...additions].map(item => [item.id, item])).values()]
  return {
    subjects: merge(seedState.subjects, subjects.results),
    chapters: merge(seedState.chapters, chapters.results),
    sections: merge(seedState.sections, sections.results),
    recent: recent.results.map(receipt),
  }
}

function json(result: unknown, status = 200) {
  return Response.json(result, { status, headers: jsonHeaders })
}
const rpcRequest = z.object({
  jsonrpc: z.literal('2.0'), id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string(), params: z.unknown().optional(),
})
function rpcError(id: string | number | null, code: number, message: string) {
  return json({ jsonrpc: '2.0', id, error: { code, message } })
}
function toolResult(message: string, structuredContent?: unknown, isError = false) {
  return { content: [{ type: 'text', text: message }], structuredContent, isError }
}
function safeFailure(error: unknown) {
  if (error instanceof RequestError || error instanceof z.ZodError) return formatError(error)
  if (error instanceof Error && /^(试卷 ID|科目 ID|章节 ID|小节 ID)/.test(error.message)) return error.message
  console.error('StudyLoop import service error', error instanceof Error ? error.name : typeof error)
  return '题库服务暂时不可用，请稍后重试。'
}

async function mcp(request: Request, env: Environment, panel?: () => string) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  let raw: unknown
  try { raw = await readJson(request) }
  catch (error) { return rpcError(null, -32700, safeFailure(error)) }
  const parsed = rpcRequest.safeParse(raw)
  if (!parsed.success) return rpcError(null, -32600, 'JSON-RPC 请求格式无效。')
  const { id, method, params } = parsed.data
  if (id === undefined) return new Response(null, { status: 202 })
  const meta = (params as { _meta?: Record<string, unknown> } | undefined)?._meta
  const modern = method === 'server/discover' || meta?.['io.modelcontextprotocol/protocolVersion'] === platformProtocol
  const result = (value: object) => json({ jsonrpc: '2.0', id, result: modern ? {
    resultType: 'complete', ...(method === 'tools/call' ? {} : { ttlMs: 0, cacheScope: 'private' }), ...value,
  } : value })
  const serverInfo = { name: 'StudyLoop', version: panelVersion }
  const capabilities = { tools: {}, resources: {} }
  const resource = { uri: panelUri, mimeType: 'text/html;profile=mcp-app', name: 'StudyLoop · 答题' }
  if (method === 'server/discover') return result({ supportedVersions: [platformProtocol], capabilities, serverInfo,
    _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } })
  if (method === 'initialize') return result({ protocolVersion: legacyProtocol, capabilities, serverInfo, instructions:lessonInstructions })
  if (method === 'ping') return result({})
  // Older clients expect the six practice tools first and the original two atlas tools last.
  if (method === 'tools/list') return result({ tools: [listTool, importTool, ...reviewTools, ...lessonTools, ...taskTools,...materialTools,handoffTool,...atlasTools] })
  if (method === 'resources/list') return result({ resources: [resource] })
  if (method === 'resources/templates/list') return result({ resourceTemplates: [] })
  if (method === 'resources/read') {
    const uri = (params as { uri?: string })?.uri
    if (!panel || !uri || ![panelUri,'ui://studyloop/practice-v3.html','ui://studyloop/practice-v3-1.html','ui://studyloop/practice-v3-0-2.html','ui://studyloop/practice-v3-0-3.html','ui://studyloop/practice-v3-1-0.html','ui://studyloop/practice-v3-1-1.html','ui://studyloop/practice-v3-2-0.html'].includes(uri)) return rpcError(id, -32002, '找不到答题资源。')
    return result({ contents: [{ ...resource, uri, text: panel(), _meta: {
      ui: { prefersBorder: false, csp: { connectDomains: [], resourceDomains: [] } },
      'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'fullscreen' },
    } }] })
  }
  if (method !== 'tools/call') return rpcError(id, -32601, '未知方法。')
  const call = z.object({ name: z.string(), arguments: z.unknown().optional() }).safeParse(params)
  if (!call.success) return rpcError(id, -32602, '工具参数格式无效。')
  try {
    const user = owner(request)
    const session = await sessionRef(user, meta)
    const site = env.STUDYLOOP_SITE_URL || request.url
    const args = call.data.arguments
    if(lessonTools.some(t=>t.name===call.data.name)){
      const data=await lessonTool(env.DB,user,seedState,call.data.name,args,session,site)
      return result(toolResult(JSON.stringify(data),data))
    }
    if(atlasTools.some(t=>t.name===call.data.name)){
      const data=await atlasTool(env.DB,user,seedState,call.data.name,args,session)
      return result(toolResult(JSON.stringify(data),data))
    }
    if(call.data.name===handoffTool.name){
      const summary=await getHandoff(env.DB,user,args)
      return result(toolResult(JSON.stringify(summary),summary))
    }
    if(materialTools.some(t=>t.name===call.data.name))return result(await materialTool(env,user,call.data.name,args??{},new URL(site).origin))
    if(taskTools.some(t=>t.name===call.data.name)){
      const data=await taskTool(env.DB,user,seedState,call.data.name,args,session,site)
      return result(toolResult(JSON.stringify(data),data))
    }
    if (call.data.name === 'open_studyloop') {
      const data = await openPanel(env.DB, user, args, session, site, await accountKey(request))
      return result({ ...toolResult(`[在原站打开 StudyLoop](${data.url})`, { url: data.url, examId: data.set?.exam.id, attemptId: data.attemptId, panelVersion, sourceMatch:data.sourceMatch }),
        _meta: { studyloop: data } })
    }
    if (call.data.name === 'get_studyloop_submission') return result(await readSubmission(env.DB, user, args, session))
    if (call.data.name === 'save_studyloop_grade') {
      const saved = await saveReview(env.DB, user, args, session)
      const url = new URL('/#results/' + saved.attemptId, site).href
      return result(toolResult(`批改已保存，${saved.total}/${saved.max} 分。[查看批改](${url})`, { ...saved, url }))
    }
    if (call.data.name === 'studyloop_workspace') {
      const { account, request: action } = z.object({ account: z.string(), request: z.unknown() }).strict().parse(args)
      if (account !== await accountKey(request)) throw new RequestError('登录账号发生变化，请重新打开面板。',403)
      const data = await reviewWorkspace(env.DB, user, action, session)
      return result({ ...toolResult('StudyLoop 同步完成。'), _meta: { studyloop: data, account, panelVersion } })
    }
    if (call.data.name === listTool.name) {
      const data = {...await catalog(env.DB, user),learning:{
        taskTools:taskTools.map(t=>t.name),materialTools:materialTools.map(t=>t.name),
        progressTool:handoffTool.name,
        privateFiles:!!env.BUCKET&&typeof env.BUCKET.get==='function'&&typeof env.BUCKET.put==='function',
      }}
      return result(toolResult(JSON.stringify(data), data))
    }
    if (call.data.name === importTool.name) {
      const args = z.object({ questionSet: z.unknown(), sourceChatUrl: chatUrl.optional() }).strict().parse(call.data.arguments)
      const item = await importQuestionSet(env.DB, user, args.questionSet, session, args.sourceChatUrl)
      const link = new URL(item.path, env.STUDYLOOP_SITE_URL || request.url).href
      return result({ ...toolResult(`${item.duplicate ? '题库中已有' : '已导入'}《${item.title}》· ${item.subject.name} / ${item.section.name}，${item.questions} 题，共 ${item.maxScore} 分。[打开试卷](${link})。`, { ...item, url: link }),
        _meta: { studyloop: await openPanel(env.DB, user, { examId: item.examId }, session, site, await accountKey(request)) } })
    }
    return result(toolResult('未知的 StudyLoop 工具。', undefined, true))
  } catch (error) { return result(toolResult(safeFailure(error), undefined, true)) }
}

async function accountKey(request: Request) {
  const data = new TextEncoder().encode('studyloop-v1:' + owner(request))
  const key = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(key), n => n.toString(16).padStart(2, '0')).join('')
}

async function reviewWorkspace(db:Environment['DB'],user:string,raw:unknown,session:string|null){
  const result=await workspace(db,user,raw,session)
  const action=raw as {action:string;attempt?:{taskLink?:string;id:string;examId:string;submittedAt:string}}
  const a=action.attempt
  // A task update cannot turn a successfully saved answer into a failed submission.
  if(action.action==='submit'&&a?.taskLink){
    await progress(db,user,{link:a.taskLink,attemptId:a.id,examId:a.examId,submittedAt:a.submittedAt})
      .catch(()=>console.warn('Task update deferred to the client'))
  }
  return result
}
async function webApi(request: Request, env: Environment, url: URL) {
  if (['/api/studyloop/review','/api/studyloop/tasks','/api/studyloop/materials','/api/studyloop/handoffs','/api/studyloop/atlas','/api/studyloop/ai'].includes(url.pathname)) {
    if (request.method !== 'POST') return json({ error: '仅接受 POST。' }, 405)
    try {
      const user = owner(request)
      if (request.headers.get('origin') !== url.origin || request.headers.get('x-studyloop-account') !== await accountKey(request))
        return json({ error: '来源或登录账号发生变化，请刷新。' }, 403)
      if(url.pathname.endsWith('/ai'))return json(await aiApi(await readAiJson(request),env))
      if(url.pathname.endsWith('/tasks'))return json(await tasksApi(env.DB,user,await readJson(request)))
      if(url.pathname.endsWith('/atlas'))return json(await atlasApi(env.DB,user,seedState,await readJson(request)))
      if(url.pathname.endsWith('/handoffs'))return json(await handoffApi(env.DB,user,await readJson(request)))
      if(url.pathname.endsWith('/materials')){
        if(request.headers.get('content-type')==='application/octet-stream')return json(await upload(request,env,user),201)
        const reply=await materialsApi(env,user,await readJson(request))
        return reply instanceof Response?reply:json(reply)
      }
      return json(await reviewWorkspace(env.DB, user, await readJson(request), null))
    } catch (error) { return json({ error: safeFailure(error) }, error instanceof RequestError ? error.status : error instanceof z.ZodError ? 400 : 503) }
  }
  if (url.pathname === '/api/studyloop/desktop') {
    try {
      const account = await accountKey(request)
      if (request.method === 'GET') return json({ account, singleImageSubmit:true })
      if (request.method !== 'POST') return json({error:'不支持的请求。'},405)
      if (request.headers.get('origin') !== url.origin || request.headers.get('x-studyloop-account') !== account)
        return json({error:'登录账号发生变化，请重新连接。'},403)
      const body = z.object({
        name:z.enum(['list_studyloop_catalog','import_question_set']),
        arguments:z.record(z.string(), z.unknown()).default({}),
      }).strict().parse(await readJson(request))
      return mcp(new Request(url.origin + '/mcp', {
        method:'POST', headers:{'Content-Type':'application/json','oai-authenticated-user-id':owner(request)},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:body}),
      }),env)
    } catch (error) { return json({ error:safeFailure(error) }, error instanceof RequestError ? error.status : 400) }
  }
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } })
  try {
    const user = owner(request)
    const expected = request.headers.get('x-studyloop-account')
    if (expected && expected !== await accountKey(request)) return json({error:'账号已切换，请刷新页面。'},403)
    const prefix = '/api/studyloop/imports'
    if (url.pathname === prefix) {
      if (url.searchParams.has('after')) {
        const after = sequenceNumber(url.searchParams.get('after'))
        const page = await env.DB.prepare(`SELECT ${columns}, payload FROM studyloop_imports WHERE owner_id = ? AND sequence > ? ORDER BY sequence ASC LIMIT ?`)
          .bind(user, after, pageSize + 1).all<StoredImport>()
        return json({ more: page.results.length > pageSize, rows: page.results.slice(0, pageSize).map(row => ({ ...receipt(row), set: JSON.parse(row.payload) })) })
      }
      const page = await env.DB.prepare(`SELECT ${columns} FROM studyloop_imports WHERE owner_id = ? ORDER BY sequence DESC LIMIT 40`)
        .bind(user).all<Omit<StoredImport, 'payload'>>()
      return json({ rows: page.results.map(receipt) })
    }
    if (url.pathname.startsWith(prefix + '/')) {
      const sequence = sequenceNumber(url.pathname.slice(prefix.length + 1))
      const row = await env.DB.prepare(`SELECT ${columns}, payload FROM studyloop_imports WHERE owner_id = ? AND sequence = ?`)
        .bind(user, sequence).first<StoredImport>()
      return row ? json({ ...receipt(row), set: JSON.parse(row.payload) }) : json({ error: '没有找到试卷。' }, 404)
    }
    return json({ error: '未知题库接口。' }, 404)
  } catch (error) { return json({ error: safeFailure(error) }, error instanceof RequestError ? error.status : 503) }
}

export function makeWorker(assets: (request: Request) => Response, panel?: () => string) {
  return {
    async fetch(request: Request, env: Environment) {
      const url = new URL(request.url)
      if (url.pathname === '/mcp') return mcp(request, env, panel)
      if (url.pathname.startsWith('/api/studyloop/')) return webApi(request, env, url)
      return assets(request)
    },
  }
}

