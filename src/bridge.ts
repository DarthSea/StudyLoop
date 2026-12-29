// A direct MCP Apps transport. Only the actual parent window can complete initialization.
import { z } from 'zod'
import { key, questionSetSchema, sourceSchema } from './model'
import { inPanel, panelVersion, sourceMatch, type SourceMatch } from './reviewProtocol'

const launcherSchema = z.object({
  account: z.string().regex(/^[a-f0-9]{64}$/), url: z.url({ protocol: /^https$/ }),
  set: questionSetSchema.nullable(), source: sourceSchema.optional(), sourceMatch, singleImageSubmit:z.boolean().optional(),
  attemptId: key.optional(), recent: z.array(z.object({ examId: key, title: z.string(), current: z.boolean(), sourceMatch:sourceMatch.optional() })),
})
export type Launcher = z.output<typeof launcherSchema>
type Mode = 'fullscreen' | 'inline'
type HostContext = {
  displayMode?: Mode; availableDisplayModes?: Mode[]; theme?: 'dark'|'light'
  'openai/occludingRects'?: { x: number; y: number; width: number; height: number }[]
}
type Capabilities = {
  message?: { text?: object; image?: object }
  openLinks?: object; serverTools?: object; experimental?: Record<string, object>
}
type Result = {
  isError?: boolean; content?: { type: string; text?: string }[]
  _meta?: { studyloop?: unknown; account?: string; panelVersion?:string }
  hostCapabilities?: Capabilities; hostContext?: HostContext; mode?: Mode
}
type Message = { id?: number; method?: string; params?: unknown }
const pending = new Map<number, { resolve: (value: Result) => void; reject: (reason: Error) => void }>()
let sequence = 0
let origin = '*'
let host: HostContext = {}
let capabilities: Capabilities = {}
let initial: ((value: Launcher) => void) | undefined
let ready = false
export let launcher: Launcher | undefined
// Only the host's tool result anchors a conversation. App-initiated calls can lack
// openai/session. Never save this evidence in IndexedDB or share it between panels.
let hostLaunch: Launcher | undefined
let launchRevision = 0
export const panelRevision = () => launchRevision
function matchFor(data:Launcher | undefined, account:string, examId:string):SourceMatch {
  if (!data || data.account !== account) return 'unknown'
  if (data.set?.exam.id===examId && data.sourceMatch!=='unknown') return data.sourceMatch
  const item=data.recent.find(row=>row.examId===examId)
  return item?.sourceMatch ?? (item?.current ? 'current' : 'unknown')
}
export function panelSource(account:string, examId:string, receipt:SourceMatch='unknown'):SourceMatch {
  if (!ready || (hostLaunch && hostLaunch.account!==account) || (launcher && launcher.account!==account)) return 'other'
  const matches=[receipt,matchFor(hostLaunch,account,examId),matchFor(launcher,account,examId)]
  if (matches.includes('other')) return 'other'
  return matches.includes('current') ? 'current' : 'unknown'
}
export const panelChanged = 'studyloop-panel-changed'
export const modeNow = () => host.displayMode
const runtime = () => (window as Window & { openai?: { sendFollowUpMessage?:(options:{prompt:string;scrollToBottom:boolean})=>Promise<unknown> } }).openai
export const canMessage = () => Boolean(capabilities.message?.text || typeof runtime()?.sendFollowUpMessage==='function')
export const canAttach = () => Boolean(capabilities.message?.image)
export const modes = () => host.availableDisplayModes ?? []

function send(message: Message) {
  if (!inPanel || parent === window) throw Error('此页面没有 MCP Apps 宿主，请使用独立站点。')
  parent.postMessage({ jsonrpc: '2.0', ...message }, origin)
}
// Do not choose another transport or offer a blind resend after a missing reply.
export class UnconfirmedMessage extends Error {
  constructor(){super('未收到宿主的消息回执。请先查看原聊天，避免重复发送。')}
}
function rpc(method: string, params: unknown, timeout = 16000) {
  const id = ++sequence
  return new Promise<Result>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(id)
      reject(method==='ui/message'?new UnconfirmedMessage():Error(method+' 未收到宿主回执。'))
    }, timeout)
    const done = () => { clearTimeout(timer); pending.delete(id) }
    pending.set(id, { resolve: r => { done(); resolve(r) }, reject: e => { done(); reject(e) } })
    try { send({ id, method, params }) } catch (error) { done(); reject(error) }
  })
}
function contextChanged(next: HostContext) {
  host = { ...host, ...next }
  const bottom = Math.max(0, ...(host['openai/occludingRects'] ?? [])
    .filter(r => r.y > innerHeight * .4 && r.width > 0 && r.height > 0).map(r => innerHeight - r.y))
  document.documentElement.style.setProperty('--host-inset', Math.min(bottom, innerHeight * .45) + 'px')
  window.dispatchEvent(new Event(panelChanged))
}
function setLauncher(data: Launcher) {
  if (launcher && launcher.account !== data.account) throw Error('登录账号已切换，请重新打开面板。')
  launcher = data
  initial?.(data)
  window.dispatchEvent(new Event(panelChanged))
  return data
}
function respond(event: MessageEvent) {
  if (event.source !== parent || (origin !== '*' && event.origin !== origin)) return
  const msg = event.data
  if (!msg || msg.jsonrpc !== '2.0') return
  if (msg.method) {
    if (!ready) return
    if (msg.method === 'ui/notifications/host-context-changed') contextChanged(msg.params ?? {})
    if (msg.method === 'ui/notifications/tool-result') {
      const parsed = launcherSchema.safeParse(msg.params?._meta?.studyloop)
      if (parsed.success) {
        launchRevision++
        hostLaunch=parsed.data
        if (!launcher || launcher.account === parsed.data.account) setLauncher(parsed.data)
      }
    }
    if (msg.method === 'ui/resource-teardown' && msg.id != null) {
      launchRevision++
      hostLaunch=undefined
      ready=false
      window.dispatchEvent(new Event('studyloop-flush'))
      parent.postMessage({ jsonrpc: '2.0', id: msg.id, result: {} }, origin)
    }
    return
  }
  const waiter = pending.get(msg.id)
  if (!waiter) return
  if (msg.error) waiter.reject(Error(msg.error.message || '宿主拒绝请求。'))
  else if (msg.result && typeof msg.result === 'object') {
    if (origin === '*' && event.origin && event.origin !== 'null') origin = event.origin
    waiter.resolve(msg.result)
  } else waiter.reject(Error('宿主回执无效。'))
}
export async function appTool(name: string, args: object) {
  if (!ready || !capabilities.serverTools) throw Error('此客户端没有向面板开放工具调用。请使用原站。')
  const result = await rpc('tools/call', { name, arguments: args }, 35000)
  if (result.isError) throw Error(result.content?.find(c => c.type === 'text')?.text || '工具请求失败。')
  if (launcher && result._meta?.account && result._meta.account !== launcher.account) throw Error('账号已切换，请重新打开面板。')
  if (result._meta?.panelVersion && result._meta.panelVersion!==panelVersion) window.dispatchEvent(new Event('studyloop-version-changed'))
  if (!result._meta?.studyloop) throw Error('客户端未返回面板数据，请使用原站。')
  return result._meta.studyloop
}
export async function choosePaper(examId?: string) {
  return setLauncher(launcherSchema.parse(await appTool('open_studyloop', examId ? { examId } : {})))
}
export async function startPanel() {
  window.addEventListener('message', respond)
  const result = await rpc('ui/initialize', {
    protocolVersion: '2026-01-26', appInfo: { name: 'StudyLoop', version: panelVersion },
    appCapabilities: { availableDisplayModes: ['inline','fullscreen'] },
  }, 8500)
  capabilities = result.hostCapabilities ?? {}
  ready = true
  contextChanged(result.hostContext ?? {})
  const first = new Promise<Launcher>(resolve => { initial = resolve })
  send({ method: 'ui/notifications/initialized', params: {} })
  const data = await Promise.race([first, new Promise<null>(done => setTimeout(() => done(null), 1600))])
  initial = undefined
  return data ?? choosePaper()
}
export async function requestMode(mode: Mode) {
  if (!modes().includes(mode)) throw Error('当前客户端未提供此显示模式。')
  const result = await rpc('ui/request-display-mode', { mode })
  if (result.mode) contextChanged({displayMode:result.mode})
  if (result.mode !== mode) throw Error('客户端保留了当前布局。可在原站使用浏览器全屏。')
}
// Call only once the host acknowledged ui/message and the sent state was saved.
// Refusing to minimize is a presentation issue, never a reason to send twice.
export async function returnToChat() {
  if (!ready || modeNow()==='inline') return
  if (modes().includes('inline')) {
    try { await requestMode('inline'); return } catch { /* Fullscreen-only hosts can close instead. */ }
  }
  if (!ready) return
  const api=(window as Window & {openai?:{requestClose?:()=>Promise<void>|void}}).openai
  if (api?.requestClose) {
    try { await api.requestClose(); return } catch { /* Use the standard notification below. */ }
  }
  send({method:'ui/notifications/request-teardown',params:{}})
}
export async function openSite(url: string) {
  const link = new URL(url)
  if (link.protocol !== 'https:' || (link.origin !== new URL(launcher!.url).origin && link.hostname !== 'chatgpt.com')) throw Error('链接来源无效。')
  if (!capabilities.openLinks) throw Error('客户端未开放外部链接，请从对话的答题链接打开。')
  const result = await rpc('ui/open-link', {url})
  if (result.isError) throw Error('客户端未能打开原站。')
}
export async function requestGrading(text: string, images: {label:string; dataUrl:string}[]) {
  if (!canMessage()) throw Error('当前宿主未开放 ui/message。请复制请求到来源聊天。')
  // Pick one transport before sending. A timeout never triggers a second message.
  const api=runtime()
  if (!capabilities.message?.text && api?.sendFollowUpMessage) {
    let timer:number|undefined,reply:unknown
    try{
      reply=await Promise.race([
        api.sendFollowUpMessage({prompt:text,scrollToBottom:true}),
        new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(new UnconfirmedMessage()),35000)}),
      ])
    }catch{throw new UnconfirmedMessage()}
    finally{clearTimeout(timer)}
    if (reply && typeof reply==='object' && 'isError' in reply && reply.isError) throw Error('客户端未接受批改消息。')
    return
  }
  const content: object[] = [{type:'text',text}]
  if (canAttach() && images.reduce((n, img) => n + img.dataUrl.length,0) < 550000) {
    for (const img of images) {
      const [type,data] = img.dataUrl.split(',')
      content.push({type:'text',text:img.label}, {type:'image',mimeType:type.slice(5).split(';')[0],data})
    }
  }
  const extension = capabilities.experimental?.['openai/message'] ? { _meta: { 'openai/message': { target:'active', send:true } } } : {}
  const result = await rpc('ui/message', { role:'user', content, ...extension }, 35000)
  if (result.isError) throw Error('客户端拒绝发消息。可复制请求回原对话。')
}
