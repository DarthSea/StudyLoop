import {z} from 'zod'

// Navigation only. These addresses must never become Worker fetch targets.
const invisible=/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/
const localDomain=/(?:^|\.)(?:localhost|localdomain|local|lan|intranet|internal|corp|private|invalid|home|arpa|onion|nip\.io|sslip\.io|xip\.io|lvh\.me|localtest\.me|localhost\.direct|local\.gd|vcap\.me)$/i
const secrets=/(?:token|password|passwd|secret|signature|credential|bearer|authorization|api[-_]?key|session[-_]?id|x-amz-|x-goog-|(?:^|[?&/])(?:sig|key|auth|code|jwt|ticket|password|sid|sso)[=/]|(?:sk-|ghp_)[a-z0-9_-]{14,}|eyJ[\w-]{10,}\.eyJ)/i
const domain=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i

function address(raw:string){
  if(raw.length>1200||!/^(https):\/\/[^/?#]+/i.test(raw)||/[\\#{}\s]/.test(raw)||invisible.test(raw))
    throw Error('请填写完整的 HTTPS 公开网址，不含空格、反斜线或片段。')
  const authority=raw.slice(8).split(/[/?]/,1)[0]
  if(/[@%]/.test(authority))throw Error('不能保存账号、密码或编码过的主机地址。')
  let url:URL, decoded:string
  try{url=new URL(raw);decoded=decodeURIComponent(raw)}catch{throw Error('网址格式无效，请核对原站地址。')}
  // The URL parser normalizes legacy IPv4 spellings, Unicode dots and IDN labels.
  const host=url.hostname
  if(url.port||url.username||url.password||host.length>253||!domain.test(host)||localDomain.test(host))
    throw Error('请使用公开域名。不能使用本机、内网、IP 地址或非标准端口。')
  if(invisible.test(decoded)||/[\\{}]|%[0-9a-f]{2}/i.test(decoded)||secrets.test(decoded)||
    /[?&](?:next|url|redirect(?:_uri)?|return(?:_to)?|target|callback|continue|dest)=/i.test(decoded)||
    /https?:\/\//i.test(decoded.slice(8)))
    throw Error('请使用公开页面链接，去掉令牌、登录信息、跳转参数和临时签名。')
  if(url.href.length>1200)throw Error('网址过长，请使用简洁的公开页面链接。')
  return url
}

const label=z.string().trim().min(1).max(60).refine(v=>!invisible.test(v))
const note=z.string().trim().max(240).refine(v=>!invisible.test(v)&&!secrets.test(v),'备注请只写资料说明，不要包含凭据。')
const link=z.string().trim().transform((value,ctx)=>{
  try{return address(value).href}
  catch(e){ctx.addIssue({code:'custom',message:(e as Error).message});return z.NEVER}
})
export const referenceSource=z.object({id:z.uuid(),name:label,url:link,note,confirmed:z.literal(true)}).strict()

function searchURL(site:string,pattern:string,query:string){
  if(pattern.split('{query}').length!==2||pattern.slice(8).split(/[/?]/,1)[0].includes('{query}'))
    throw Error('搜索模板须在路径或参数中包含一个 {query}。')
  const probe=address(pattern.replace('{query}','studyloopquery'))
  if(probe.origin!==address(site).origin||!probe.href.includes('studyloopquery'))
    throw Error('搜索模板必须使用原站同一域名，且保留搜索词。')
  const word=query.trim()
  if(!word||word==='.'||word==='..'||word.length>100||invisible.test(word)||secrets.test(word)||/[:/\\@]/.test(word))
    throw Error('请只输入公开关键词，不要输入链接或凭据。')
  let url:URL
  try{url=new URL(pattern.replace('{query}',encodeURIComponent(word)))}catch{throw Error('搜索词格式无效。')}
  if(url.origin!==probe.origin)throw Error('搜索目标不匹配。')
  return url.href
}
const fields={id:z.uuid(),name:label,disabled:z.boolean()}
const website=z.object({...fields,kind:z.literal('web'),url:link,note,search:z.string().trim().max(1200)}).strict().superRefine((s,ctx)=>{
  if(!s.search)return
  try{searchURL(s.url,s.search,'参考')}
  catch(e){ctx.addIssue({code:'custom',path:['search'],message:(e as Error).message})}
})

// External references live in this browser. The Worker accepts only their short descriptive label.
const credentials=/(?:提取码|取件码|访问码|密码(?!学)|口令|登录凭据|(?:^|[^a-z])(?:pwd|passcode|passphrase|cookie|access[-_]?code|share[-_]?key|sign|pin|auth[-_]?key)(?![a-z]))/i
const publicLabel=label.refine(v=>!secrets.test(v)&&!credentials.test(v)&&!/(?:https?:|magnet|\burn:|btih|tracker|\.torrent|[?&=@#%\\/]|[a-z0-9_-]{24,})/i.test(v),
  '请只填写简短的资料名称，不要写入网址、标识或口令。')
const localFields={...fields,name:publicLabel}
const sharePath=/^\/(?:(?:s|t|share|drive\/folders)\/[a-z0-9_-]{3,180}|file\/d\/[a-z0-9_-]{3,180}\/view)\/?$/i
const share=z.string().trim()
  .refine(v=>!/[?#%\\]/.test(v)&&!credentials.test(v)&&!v.includes('/../')&&!v.includes('/./'),'只填写原始分享页地址，去除查询参数、签名、口令和片段。')
  .pipe(link).refine(v=>sharePath.test(new URL(v).pathname),'请输入公开分享页，例如 https://files.example.org/s/book-01。')
const drive=z.object({...localFields,kind:z.literal('drive'),url:share}).strict()
// No URI handler. No optional parameters, trackers, display names or other extensions.
const magnet=z.object({...localFields,kind:z.literal('magnet'),magnet:z.string().trim()
  .regex(/^magnet:\?xt=urn:btih:[a-f0-9]{40}$/i,'只允许单个 40 位十六进制 BTIH 标识，不含 Tracker 或其他参数。')
  .transform(v=>v.toLowerCase())}).strict()
const torrent=z.object({...localFields,kind:z.literal('torrent'),sha256:z.string().regex(/^[a-f0-9]{64}$/,'请选择有效的 .torrent 文件。')}).strict()
export const localReference=z.object({id:z.uuid(),name:publicLabel,kind:z.enum(['drive','magnet','torrent']),confirmed:z.literal(true)}).strict()
export const storedSite=z.preprocess(raw=>raw&&typeof raw==='object'&&!('kind' in raw)?{kind:'web',...raw}:raw,
  z.discriminatedUnion('kind',[website,drive,magnet,torrent]))
// Apply the extra checks to new entries and uploads. A legacy source must
// never prevent the rest of the saved library from being read.
export function webInputIssue(s:{url:string;name:string;note:string;search?:string}){
  const sensitive=/(?:[?&;/\s]|^)(?:pwd|pass(?:code|phrase)?|cookie|access[-_]?code|login[-_]?ticket|sign|pin|share[-_]?key|auth[-_]?key|提取码|取件码|访问码|密码|口令)\s*[=:：]/i
  for(const target of [s.url,s.search]){
    if(!target)continue
    try{
      const href=new URL(target)
      if(sharePath.test(decodeURIComponent(href.pathname)))return '这类分享页请用「网盘」登记，去掉参数，避免链接随文档上传。'
      if(sensitive.test(decodeURIComponent(target)))return '请去掉网址或搜索模板中的口令和签名。'
    }catch{return '请核对网址和搜索模板。'}
  }
  if([s.name,s.note].some(v=>secrets.test(v)||sensitive.test(v)||/提取码|取件码|访问码|口令|密码(?!学)|magnet:\?|\.torrent\b|https?:\/\/[^\s]+\/(?:s|t|share|file\/d|drive\/folders)\//i.test(v)))
    return '名称和备注只填写资料说明，不要包含口令、磁力链接或种子文件名。'
  return ''
}
export const sourceSite=storedSite.superRefine((s,ctx)=>{
  if(s.kind!=='web')return
  const issue=webInputIssue(s)
  if(issue)ctx.addIssue({code:'custom',message:issue})
})
export type SourceSite=z.infer<typeof sourceSite>
export type SourceKind=SourceSite['kind']
export const sourceLabels={web:'网站',drive:'网盘',magnet:'磁力',torrent:'种子'} as const
export function identity(s:SourceSite){
  if(s.kind==='magnet')return s.magnet
  if(s.kind==='torrent')return 'sha256:'+s.sha256
  return s.url.replace(/\/$/,'')
}
export function searchLink(site:SourceSite,query:string){
  if(site.kind!=='web'||site.disabled||!site.search||!query.trim()||webInputIssue(site))return ''
  return searchURL(site.url,site.search,query)
}
export function fileReference(source:SourceSite,url:string,remark:string){
  if(source.disabled)throw Error('来源已停用，请先核实入口。')
  if(source.kind!=='web'){
    const {id,name,kind}=source
    return localReference.parse({id,name,kind,confirmed:true})
  }
  const ref=referenceSource.parse({id:source.id,name:source.name,url,note:remark,confirmed:true})
  const issue=webInputIssue(ref)
  if(issue)throw Error(issue)
  if(new URL(ref.url).origin!==new URL(source.url).origin)throw Error('请使用该来源同一域名下的公开资料页。')
  return ref
}
