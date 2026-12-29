import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdir,readFile,writeFile,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {unzipSync,strFromU8} from 'fflate'
import {chrome,site,url,click,call} from './v3-fixture.mjs'
import {materialEnv,pack} from './material-env.mjs'

const out='.test-results/scan-ocr'
const sample=f=>readFile(new URL('./fixtures/'+f,import.meta.url))
const jsonFile=obj=>({name:'result.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))})
const offline=async(page,blocked)=>page.route(/^https?:\/\/(?!studyloop-test\.local\/)/,route=>{
  blocked.push(route.request().resourceType());return route.abort()
})

test('普通浏览器 · 下载单页包 → Windows 离线 OCR → 导回与错页拦截 → 明确确认及 MCP 引用',{timeout:70000},async t=>{
  const db=materialEnv(),browser=await chrome(),page=await site(browser,db),issues=[]
  t.after(async()=>{await browser.close();db.close()})
  await offline(page,issues)
  await mkdir(out,{recursive:true})
  page.on('pageerror',e=>issues.push(e.message))
  page.on('console',m=>{if(m.type()==='error')issues.push(m.text().slice(0,150))})
  const file=await sample('scan-notes.pdf'),answer=JSON.parse(await sample('scan-text.json'))[1]
  const dialog=page.locator('dialog'),draft=page.getByLabel('校对草稿',{exact:true})
  const button=name=>page.getByRole('button',{name,exact:true})
  const shot=async n=>{await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:out+'/'+n+'.png',animations:'disabled'})}
  const sent=[]
  page.on('request',r=>{
    if(r.headers()['content-type']==='application/json'&&r.url()===url+'/api/studyloop/materials'&&r.postDataJSON().action==='confirmScan')sent.push(r.postDataJSON().data.position)
  })
  await page.goto(url+'/')
  assert.equal(await page.evaluate(()=>typeof window.studyLoopLocalScan),'undefined')
  assert.equal(db.env.verifyScanPdf,undefined)
  await page.getByRole('navigation',{name:'快捷导航'}).getByRole('link',{name:'资料库'}).click()
  await click(page,'上传资料')
  await dialog.locator('input[type=file]').setInputFiles({name:'scan-notes.pdf',mimeType:'application/pdf',buffer:file})
  await dialog.locator('.filename').waitFor()
  await page.getByLabel('资料名称',{exact:true}).fill('离散数学 · 图的遍历')
  await page.getByLabel('科目',{exact:true}).fill('计算机基础')
  await click(page,'添加到资料库')
  await page.locator('.reader.loaded').waitFor({timeout:18000})
  const doc=(await (await db.request('list',{})).json()).files[0]
  const read=async n=>(await call(db,'read_studyloop_material',{id:doc.id,position:n})).structuredContent
  const find=async()=>(await call(db,'search_studyloop_materials',{query:'广度优先遍历'})).structuredContent.results
  await click(page,'下一页')
  await page.locator('.scan-entry').filter({hasText:'第 2 页 · 未识别'}).waitFor()
  await click(page,'扫描识别')
  await button('下载本页识别包').waitFor()
  await page.locator('.study-feedback .u435-t').first().waitFor({state:'detached'})
  assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1))
  await shot('web-01-kit')
  const download=page.waitForEvent('download')
  await click(page,'下载本页识别包')
  const artifact=await download
  assert.equal(artifact.suggestedFilename(),'StudyLoop-OCR-p2-zh-Hans-CN.zip')
  const files=unzipSync(await readFile(await artifact.path()))
  assert.deepEqual(Object.keys(files).sort(),['Start-OCR.cmd','job.json','page.png','read-scan.ps1'])
  const job=JSON.parse(strFromU8(files['job.json']))
  assert.deepEqual(job,{document:doc.digest,position:2,language:'zh-Hans-CN'})
  assert.equal(Buffer.from(files['page.png']).subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  const script=await readFile(new URL('../scripts/read-scan.ps1',import.meta.url),'utf8')
  assert.equal(strFromU8(files['read-scan.ps1']).replaceAll('\r\n','\n'),script.replaceAll('\r\n','\n'))
  assert.equal(strFromU8(files['Start-OCR.cmd']),[
    '@echo off','setlocal DisableDelayedExpansion',
    '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -NonInteractive -File "%~dp0read-scan.ps1" -Language zh-Hans-CN -FromPackage',
    'if not errorlevel 1 exit /b 0',
    'echo Cannot read this page. Check the installed Windows OCR language or type the text manually.',
    'pause','exit /b 1','',
  ].join('\r\n'))
  let result
  if(process.platform==='win32'){
    const cwd=await mkdtemp(resolve(out,'kit-'))
    for(const [key,data] of Object.entries(files))await writeFile(join(cwd,key),data,{flag:'wx'})
    execFileSync(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command','& .\\Start-OCR.cmd; exit $LASTEXITCODE'],{cwd,timeout:22000,windowsHide:true,stdio:['ignore','pipe','pipe']})
    result=JSON.parse(await readFile(join(cwd,'result.json'),'utf8'))
    assert.match(result.lines.join('').replaceAll(' ',''),/队列|顶点|遍历/)
    t.diagnostic('Actual Start-OCR.cmd and Windows OCR generated result.json from downloaded PDF p2 without an exposed binding.')
  }else{
    result={...job,lines:answer.split('\n')}
    t.diagnostic('Non-Windows: synthetic import only, Windows OCR not run.')
  }
  const input=dialog.locator('input[type=file]')
  for(const bad of [{...result,position:1},{...result,document:'0'.repeat(64)},{...result,lines:[{}]},{...result,lines:[]},{...result,confirmed:true}]){
    await input.setInputFiles(jsonFile(bad))
    await dialog.getByRole('alert').waitFor()
    assert.equal(await draft.inputValue(),'')
    assert.ok(await button('确认并加入索引').isDisabled())
  }
  const chooser=page.waitForEvent('filechooser')
  await click(page,'导入识别稿')
  await (await chooser).setFiles(jsonFile(result))
  await dialog.getByRole('status').filter({hasText:'需复核'}).waitFor()
  assert.match(await draft.inputValue(),/队列|顶点|遍历/)
  assert.equal(await input.count(),0)
  assert.ok(await button('确认并加入索引').isDisabled())
  assert.deepEqual(sent,[])
  assert.equal((await read(2)).text,'')
  assert.deepEqual(await find(),[])
  await shot('web-02-review')
  await draft.fill(answer)
  await dialog.getByRole('checkbox',{name:/我已对照/}).check()
  await click(page,'确认并加入索引')
  await button('查看校对文字').waitFor()
  assert.deepEqual(sent,[2])
  assert.equal((await read(1)).text,'')
  const final=await read(2)
  assert.equal(final.text,answer)
  assert.equal(final.citationOptions[0].position,2)
  assert.equal((await find())[0].position,2)
  assert.deepEqual(Buffer.from(await (await db.request('original',{id:doc.id})).arrayBuffer()),file)
  await click(page,'查看校对文字')
  await dialog.getByLabel('校对正文').waitFor()
  await shot('web-03-confirmed')
  await click(page,'返回原件')
  await click(page,'上一页')
  await page.locator('.scan-entry').filter({hasText:'第 1 页 · 未识别'}).waitFor()
  await click(page,'扫描识别')
  await draft.fill('手工录入合成示例')
  await dialog.getByRole('checkbox',{name:/我已对照/}).check()
  await click(page,'确认并加入索引')
  await button('查看校对文字').waitFor()
  assert.equal((await read(1)).text,'手工录入合成示例')
  assert.equal((await read(2)).text,answer)
  assert.deepEqual(sent,[2,1])
  assert.deepEqual(issues,[])
  t.diagnostic('Mismatched file/page, invalid draft and empty output blocked. P2 reviewed before indexing, P1 manual only. Original hash unchanged, no outbound request.')
})

test('普通网页 · 老索引缺少文字或页数过期时仍可看原件，禁止对原文字层启动校对',async t=>{
  const db=materialEnv(),browser=await chrome(),page=await site(browser,db),issues=[]
  t.after(async()=>{await browser.close();db.close()})
  await offline(page,issues)
  for(const [name,parts] of [['graph.pdf',['','','']],['scan-notes.pdf',['']]]){
    const meta={title:name,subject:'合成测试',year:'2026',chapter:'',kind:'讲义',filename:name,format:'PDF',mime:'application/pdf'}
    // Simulate legacy metadata directly for the reader. The production browser parses the physical page.
    const response=await db.request('upload',pack(await sample(name),meta,parts))
    assert.equal(response.status,201)
    const {file}=await response.json()
    await page.goto(url+'/#materials/'+file.id+'/1')
    await page.locator('.reader.loaded canvas[aria-label*="'+name+'"]').waitFor()
    assert.equal(await page.locator('.scan-entry').count(),0)
  }
  assert.deepEqual(issues,[])
})
