import {zipSync,strToU8} from 'fflate'
import {z} from 'zod'
import script from '../../scripts/read-scan.ps1?raw'
import {download} from './documents'
import {position,segment,type ScanMethod} from './material'

type Language=Exclude<ScanMethod,'manual'>
const result=z.object({
  document:z.string().regex(/^[a-f0-9]{64}$/),position,language:z.enum(['zh-Hans-CN','en-US']),
  lines:z.array(z.string()).max(40000),
}).strict()
export function scanKit(png:string,document:string,page:number,language:Language){
  const bytes=Uint8Array.from(atob(png.slice(22)),c=>c.charCodeAt(0))
  if(bytes.length>16777216)throw Error('本页图像过大，请对照原件手工录入。')
  // All paths and arguments are fixed. User data is only ever written as JSON or PNG.
  const start=[
    '@echo off','setlocal DisableDelayedExpansion',
    '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -NonInteractive -File "%~dp0read-scan.ps1" -Language '+(language==='en-US'?'en-US':'zh-Hans-CN')+' -FromPackage',
    'if not errorlevel 1 exit /b 0',
    'echo Cannot read this page. Check the installed Windows OCR language or type the text manually.',
    'pause','exit /b 1','',
  ].join('\r\n')
  const zip=zipSync({
    'Start-OCR.cmd':strToU8(start),'read-scan.ps1':strToU8(script.replace(/\r?\n/g,'\r\n')),
    'page.png':bytes,'job.json':strToU8(JSON.stringify({document,position:page,language})),
  },{level:0})
  download(new Blob([Uint8Array.from(zip)],{type:'application/zip'}),'StudyLoop-OCR-p'+page+'-'+language+'.zip')
}

export async function readScan(file:File,document:string,page:number){
  if(file.size>512000)throw Error('识别稿过大，请按页核对后手工录入。')
  let value:unknown
  try{value=JSON.parse(await file.text())}catch{throw Error('请导入本页识别包生成的 result.json。')}
  const parsed=result.safeParse(value)
  if(!parsed.success)throw Error('请导入本页识别包生成的 result.json。')
  const r=parsed.data
  if(r.document!==document||r.position!==page)throw Error('识别稿与当前原件或页码不一致，请选择本页的结果。')
  const raw=r.lines.join('\n').trim()
  if(!raw)throw Error('未识别到文字，请切换语言或手工录入。')
  const text=r.language==='zh-Hans-CN'?raw.replace(/(?<=[\p{Script=Han}，。；：、！？]) +(?=[\p{Script=Han}，。；：、！？])/gu,''):raw
  if(!segment.safeParse(text).success||/[\u200b\ufeff]/.test(text))throw Error('识别稿过长或含无效字符，请手工核对录入。')
  return {text,language:r.language}
}
