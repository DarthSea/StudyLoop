import {unzipSync,zipSync,strToU8} from 'fflate'
import {z} from 'zod'
import {account} from '../storage'
import {service} from './client'
import {material,fileType,validFile,uploadIndex,indexedPage,digest,maxIndex,maxParts,maxFile,type Material,type Metadata,type Draft} from './material'
export type Attributes=Pick<Metadata,'title'|'year'|'chapter'|'subject'|'kind'|'webSource'>

export async function pdfReader(bytes:ArrayBuffer){
  const [{getDocument,GlobalWorkerOptions},{default:path}]=await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  GlobalWorkerOptions.workerSrc=path
  // Scanned A4 pages at 600 dpi can exceed 34 million pixels. Retain a finite decoder cap.
  return getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:true,useWasm:false,disableAutoFetch:true,
    disableStream:true,enableXfa:false,stopAtErrors:false,maxImageSize:40000000,isOffscreenCanvasSupported:false})
}
export async function checkFile(f:File){
  if(!fileType(f.name))throw Error('请选择 PDF、DOCX、PNG、JPEG 或 WebP 文件。')
  if(!f.size||f.size>maxFile)throw Error('每份资料须大于 0 字节且不超过 10 MB。')
  if(!validFile(f.name,new Uint8Array(await f.arrayBuffer())))throw Error('文件内容与扩展名不一致，或格式无法读取。')
}
function wordSections(data:Uint8Array){
  const key='word/document.xml'
  const xml=unzipSync(data,{filter:f=>f.name===key&&f.originalSize<=5*1024*1024})[key]
  if(!xml||xml.byteLength>5*1024*1024)throw Error('无法读取 Word 正文，或解压后的正文超过 5 MB。')
  const raw=new TextDecoder().decode(xml)
  if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('不支持带有外部声明的文档。')
  const doc=new DOMParser().parseFromString(raw,'application/xml')
  if(doc.querySelector('parsererror'))throw Error('无法读取 Word 正文。')
  const parts=['']
  for(const p of doc.getElementsByTagNameNS('*','p')){
    if(parts[parts.length-1].length>2100)parts.push('')
    for(const el of p.getElementsByTagName('*')){
      if(el.localName==='t')parts[parts.length-1]+=el.textContent??''
      else if(el.localName==='tab')parts[parts.length-1]+='  '
      else if(el.localName==='br'){
        if([...el.attributes].some(a=>a.localName==='type'&&a.value==='page'))parts.push('')
        else parts[parts.length-1]+='\n'
      }
    }
    parts[parts.length-1]+='\n'
  }
  const sections=parts.map(p=>p.trim()).filter(Boolean)
  if(!sections.length)throw Error('没有找到 Word 文字正文。仅含图片时请先另存为 PDF。')
  return sections
}
async function extract(f:File,progress:(s:string)=>void){
  const type=fileType(f.name)!
  if(type.format==='图片'){
    const image=await createImageBitmap(f).catch(()=>{throw Error('无法解码这张图片。')})
    const size=image.width*image.height;image.close()
    if(size>26000000)throw Error('图片超过 2600 万像素，请缩小后上传。')
    return ['']
  }
  const bytes=await f.arrayBuffer()
  if(type.format==='Word')return wordSections(new Uint8Array(bytes))
  const loading=await pdfReader(bytes)
  try{
    const pdf=await loading.promise
    if(pdf.numPages>maxParts)throw Error('单份 PDF 最多 '+maxParts+' 页，请拆分后上传。')
    const parts:string[]=[]
    let used=0
    for(let n=1;n<=pdf.numPages;n++){
      progress('正在读取第 '+n+' / '+pdf.numPages+' 页')
      const page=await pdf.getPage(n),content=await page.getTextContent()
      const text=content.items.map(it=>'str' in it?it.str+(it.hasEOL?'\n':''):'').join('').replaceAll('\0','').trim()
      page.cleanup()
      used+=new TextEncoder().encode(text).length
      if(used>maxIndex||text.length>40000)throw Error('文字索引过长，请把资料分卷上传。')
      parts.push(text)
    }
    return parts
  }catch(error){
    if(error instanceof Error&&error.name==='PasswordException')throw Error('请先解除 PDF 的打开密码。')
    if(error instanceof Error&&/单份 PDF|文字索引/.test(error.message))throw error
    throw Error('无法读取 PDF，请检查文件是否完整，或另存为标准 PDF。')
  }finally{await loading.destroy()}
}
const api='/api/studyloop/materials'
const send=(type:string,body:BodyInit)=>fetch(api,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':type,'X-StudyLoop-Account':account},body})
export async function storeFile(file:File,attrs:Attributes,progress:(s:string)=>void){
  await checkFile(file)
  progress('正在建立文字索引…')
  const parts=await extract(file,progress)
  const data=uploadIndex.safeParse({meta:{...attrs,filename:file.name,...fileType(file.name)},parts})
  if(!data.success)throw Error('请检查文件名、章节和正文长度。单份资料最多 400 页或段，单段 4 万字符。')
  const text=new TextEncoder().encode(JSON.stringify(data.data)),header=new ArrayBuffer(4)
  if(text.length>maxIndex)throw Error('文字索引过长，请分卷上传。')
  new DataView(header).setUint32(0,text.length)
  progress('正在保存原件和文字索引…')
  const res=await send('application/octet-stream',new Blob([header,text,file]))
  const result=await res.json().catch(()=>null)
  if(!res.ok||!result)throw Error(result?.error??'无法确认上传，请刷新资料库后再试。')
  return material.parse(result.file)
}
export async function editFile(m:Material,changes:Attributes){
  return (await service('materials','edit',{id:m.id,revision:m.revision,changes},z.object({file:material}))).file
}
export async function original(m:Material){
  const r=await send('application/json',JSON.stringify({action:'original',data:{id:m.id}}))
  if(!r.ok)throw Error((await r.json().catch(()=>null))?.error??'无法读取原件。')
  const bytes=await r.arrayBuffer()
  if(bytes.byteLength!==m.bytes||await digest(new Uint8Array(bytes))!==m.digest)throw Error('文件校验失败，请刷新后重试。')
  return new File([bytes],m.filename,{type:m.mime})
}
export function download(file:Blob,name:string){
  const url=URL.createObjectURL(file),a=document.createElement('a')
  a.download=name;a.href=url;document.body.append(a);a.click();a.remove()
  window.setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export async function bundle(ms:Material[],drafts:Draft[],progress:(s:string)=>void){
  const archive:Record<string,Uint8Array>={},entries=[]
  for(const [i,m] of ms.entries()){
    progress('正在导出 '+(i+1)+' / '+ms.length)
    const path='原文件/'+String(i+1).padStart(3,'0')+'-'+m.filename.replace(/[\x00-\x1f<>:"/\\|?*]/g,'_').slice(-140)
    const {parts}=await service('materials','index',{id:m.id,revision:m.revision},z.object({parts:z.array(indexedPage)}))
    archive[path]=new Uint8Array(await (await original(m)).arrayBuffer())
    entries.push({...m,path,parts})
  }
  archive['资料索引.json']=strToU8(JSON.stringify({version:1,exportedAt:new Date().toISOString(),entries,drafts},null,2))
  download(new Blob([Uint8Array.from(zipSync(archive,{level:0}))],{type:'application/zip'}),'StudyLoop-学习资料与试题草稿.zip')
}
