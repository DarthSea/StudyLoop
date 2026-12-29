import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
const script=fileURLToPath(new URL('./read-scan.ps1',import.meta.url))
const languages=['zh-Hans-CN','en-US']

// No URL listener, downloaded language packs, shell interpolation or temp image files.
export async function recognize(png,lang){
  if(process.platform!=='win32'||!languages.includes(lang))throw Error('engine unavailable')
  if(!Buffer.isBuffer(png)||png.length<32||png.length>16777216||png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||
    png.toString('ascii',12,16)!=='IHDR')throw Error('not a PNG')
  const w=png.readUInt32BE(16),h=png.readUInt32BE(20)
  if(!w||!h||w>3000||h>3000||w*h>4200000)throw Error('invalid dimensions')
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const data=await new Promise((resolve,reject)=>{
    const proc=execFile(exe,['-NoLogo','-NoProfile','-NonInteractive','-File',script,'-Language',lang],
      {timeout:18000,maxBuffer:512000,windowsHide:true,encoding:'utf8'},(err,stdout)=>err?reject(err):resolve(stdout))
    proc.stdin.on('error',()=>{})
    proc.stdin.end(png)
  })
  const {language,lines}=JSON.parse(data)
  if(language!==lang||!Array.isArray(lines)||lines.some(l=>typeof l!=='string'))throw Error('invalid OCR output')
  const raw=lines.join('\n').trim()
  // Windows may put spaces between individual Han characters. Preserve English word boundaries.
  const text=lang==='zh-Hans-CN'?raw.replace(/(?<=[\p{Script=Han}，。；：、！？]) +(?=[\p{Script=Han}，。；：、！？])/gu,''):raw
  return {language,raw,text}
}

export async function attachScanEngine(page,origin,engine=recognize){
  let busy=false
  await page.exposeBinding('studyLoopLocalScan',async({frame},data,lang)=>{
    if(frame!==page.mainFrame()||new URL(frame.url()).origin!==origin||busy||!languages.includes(lang)||
      typeof data!=='string'||data.length>22369624||!data.startsWith('data:image/png;base64,'))return {error:'unavailable'}
    busy=true
    try{
      const result=await engine(Buffer.from(data.slice(22),'base64'),lang)
      if(!result.text)return {error:'empty'}
      if(result.text.length>40000)return {error:'length'}
      return {language:result.language,text:result.text}
    }catch(e){return {error:e.code===3?'language':'unavailable'}}
    finally{busy=false}
  })
}
