import {z} from 'zod'
import {localReference,referenceSource,webInputIssue} from './webSource'
export const categories=['讲义','教材','试卷','笔记'] as const
export const quota=128*1024*1024,maxFile=10*1024*1024,maxParts=400,maxIndex=1_400_000,maxFiles=250
export const indexQuota=24*1024*1024
export const title=z.string().trim().min(1).max(150).regex(/^[^\u0000-\u001f]+$/)
export const fileName=title.refine(v=>!/[/\\:*?"<>|]/.test(v)&&!v.startsWith('.'),'文件名包含不支持的符号，请重命名。')
export const format=z.enum(['PDF','Word','图片'])
export const mode=z.enum(['原题','AI 改编'])
export const position=z.number().int().min(1).max(maxParts)
export const citation=z.object({id:z.uuid(),title,format,position,type:mode}).strict()
export type Citation=z.infer<typeof citation>
const indexState={textPages:z.number().int().min(0).max(maxParts).optional()}
export const fields=z.object({
  webSource:z.union([referenceSource.extend(indexState),localReference.extend(indexState)]).optional(),
  title,kind:z.enum(categories),subject:title,chapter:title.or(z.literal('')),year:z.string().regex(/^\d{4}$/).or(z.literal('')),
  filename:fileName,format,mime:z.enum(['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/png','image/jpeg','image/webp']),
}).strict()
export const segment=z.string().max(40000).refine(v=>!v.includes('\0'))
export const uploadIndex=z.object({meta:fields,parts:z.array(segment).min(1).max(maxParts)}).strict().superRefine(({meta},ctx)=>{
  const ref=meta.webSource
  if(!ref||!('url' in ref))return
  const issue=webInputIssue(ref)
  if(issue)ctx.addIssue({code:'custom',message:issue,path:['meta','webSource']})
})
export const material=fields.extend({
  revision:z.number().int().positive(),
  id:z.uuid(),count:position,bytes:z.number().int().positive(),createdAt:z.iso.datetime(),status:z.enum(['ready','uploading','deleting']),
  digest:z.string().regex(/^[0-9a-f]{64}$/),indexBytes:z.number().int().positive(),
})
export const draftInput=z.object({id:z.uuid(),file:z.uuid(),page:position,type:mode,text:z.string().trim().min(1).max(5000),excerpt:z.string().trim().max(1800)}).strict()
export const draft=draftInput.extend({createdAt:z.iso.datetime(),name:title,location:z.string()})
export const materialList=z.object({files:z.array(material),drafts:z.array(draft),available:z.boolean()})
export const scanMethod=z.enum(['zh-Hans-CN','en-US','manual'])
export type ScanMethod=z.infer<typeof scanMethod>
export const scanKey=z.string().regex(/^[a-f0-9]{32}$/)
export const indexedPage=z.object({position,text:segment,reviewed:scanMethod.optional()})
export const readingPage=indexedPage.extend({reviewKey:scanKey.optional()})
export const searchResult=z.object({id:z.uuid(),position,match:z.string()})
export type Material=z.infer<typeof material>
export type Metadata=z.infer<typeof fields>
export type Draft=z.infer<typeof draft>
export type DraftInput=z.infer<typeof draftInput>
export type PageInfo={number:number;count:number;text:string;error?:string;reviewKey?:string;reviewed?:ScanMethod}
export function fileType(name:string){
  const ext=name.toLowerCase().split('.').pop()
  switch(ext){
    case 'pdf':return {format:'PDF',mime:'application/pdf'} as const
    case 'docx':return {format:'Word',mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'} as const
    case 'png':return {format:'图片',mime:'image/png'} as const
    case 'jpg':case 'jpeg':return {format:'图片',mime:'image/jpeg'} as const
    case 'webp':return {format:'图片',mime:'image/webp'} as const
    default:return null
  }
}
export function validFile(name:string,bytes:Uint8Array){
  const kind=fileType(name)
  if(!kind||bytes.length<12)return false
  const sig=String.fromCharCode(...bytes.subarray(0,12))
  if(kind.format==='PDF')return sig.startsWith('%PDF-')
  if(kind.format==='Word')return sig.startsWith('PK\x03\x04')&&new TextDecoder('latin1').decode(bytes.subarray(-Math.min(1024*1024,bytes.length))).includes('word/document.xml')
  if(kind.mime==='image/png')return sig.startsWith('\x89PNG\r\n\x1a\n')
  if(kind.mime==='image/webp')return sig.startsWith('RIFF')&&sig.endsWith('WEBP')
  return bytes[0]===255&&bytes[1]===216&&bytes[2]===255
}
export const bytes=(n:number)=>n>=1048576?(n/1048576).toFixed(2)+' MB':n>=1024?Math.round(n/1024)+' KB':n+' B'
export const pageName=(m:{format:string},n:number)=>m.format==='Word'?'第 '+n+' 段':m.format==='图片'?'图 1':'第 '+n+' 页'
export const totalBytes=(ms:Material[])=>ms.reduce((a,b)=>a+b.bytes,0)
export const reference=(m:Material,n:number,type:Citation['type']):Citation=>({id:m.id,title:m.title,format:m.format,position:n,type})
export const locationOf=(m:{title:string;format:string},p:number)=>'《'+m.title+'》 · '+pageName(m,p)
export async function digest(data:Uint8Array<ArrayBuffer>){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('')
}
