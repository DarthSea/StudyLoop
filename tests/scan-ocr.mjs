import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import {chrome,site,url,user,click,call,accountFor,database,baseline,migration,changes} from './v3-fixture.mjs'
import {materialEnv,pack} from './material-env.mjs'
import {verifyScanPdf} from '../scripts/verify-scan-pdf.mjs'
import {recognize,attachScanEngine} from '../scripts/scan-engine.mjs'

const sample=f=>readFile(new URL('./fixtures/'+f,import.meta.url))
const pdf=await sample('scan-notes.pdf'),image=await sample('scan-queue.png')
const source={name:'松林练习册',id:crypto.randomUUID(),kind:'drive',confirmed:true}
const meta={title:'课堂资料',subject:'示例课',year:'2026',chapter:'扫描',kind:'讲义',filename:'scan-notes.pdf',format:'PDF',mime:'application/pdf',webSource:source}
const picture={...meta,filename:'scan-queue.png',format:'图片',mime:'image/png',webSource:undefined}
const mcpRead='read_studyloop_material',mcpSearch='search_studyloop_materials'
const localDb=()=>{const db=materialEnv();db.env.verifyScanPdf=verifyScanPdf;return db}
const out='.test-results/scan-ocr'
const requestPage=async(db,id,position)=>(await (await db.request('page',{id,position})).json())
const read=async(db,id,position,who=user)=>(await call(db,mcpRead,{id,position},who)).structuredContent
const find=async(db,query,who=user)=>(await call(db,mcpSearch,{query},who)).structuredContent.results
const list=async db=>(await (await db.request('list',{})).json()).files

test('旧结构仅新增可空字段，原文、页码、账号和历史不回填',async t=>{
  const sql=await readFile(new URL('../drizzle/0006_studyloop_scan_review.sql',import.meta.url),'utf8')
  const prior=changes.indexOf(sql)
  assert.ok(prior>0)
  const db=database(':memory:',false)
  t.after(db.close)
  db.store.exec(baseline+'\n'+migration+'\n'+changes.slice(0,prior))
  const id=crypto.randomUUID()
  db.store.prepare("INSERT INTO studyloop_materials(owner_id,id,object_key,digest,meta,search_key,bytes,index_bytes,segments,status,created_at) VALUES(?,?,?,?,?,'',100,140,2,'ready',?)")
    .run(user,id,'synthetic-object','a'.repeat(64),JSON.stringify(meta),new Date().toISOString())
  const insert=db.store.prepare('INSERT INTO studyloop_material_parts(owner_id,material_id,position,body) VALUES(?,?,?,?)')
  insert.run(user,id,1,'保留旧原文');insert.run(user,id,2,'')
  db.store.prepare('INSERT INTO studyloop_material_drafts VALUES(?,?,?,?,?,?)').run(user,crypto.randomUUID(),id,1,'{}',new Date().toISOString())
  const before=db.store.prepare('SELECT * FROM studyloop_materials').get()
  db.store.exec(sql)
  const {source_snapshot,...after}=db.store.prepare('SELECT * FROM studyloop_materials').get()
  assert.equal(source_snapshot,null)
  assert.deepEqual(after,{...before})
  const rows=db.store.prepare('SELECT * FROM studyloop_material_parts ORDER BY position').all()
  assert.deepEqual(rows.map(p=>[p.body,p.review_method,p.review_receipt]),[['保留旧原文',null,null],['',null,null]])
  assert.equal(db.store.prepare('SELECT count(*) AS n FROM studyloop_material_drafts').get().n,1)
  assert.deepEqual(db.store.prepare('PRAGMA foreign_key_check').all(),[])
})

test('确认接口 · 真实 PDF 校验、错号错页、已有文字、假索引、容量回退及并发重复',async t=>{
  const db=localDb()
  t.after(db.close)
  const send=(parts,fields=meta,bytes=pdf)=>db.request('upload',pack(bytes,fields,parts))
  for(const parts of [[''],['','伪造正文'],['','',''],[{text:'正文',reviewed:'manual'},'']])
    assert.equal((await send(parts)).status,400)
  for(const more of [{review_method:'en-US'},{reviewKey:'a'.repeat(32)},{webSource:{...source,textPages:2}}])
    assert.equal((await send(['',''],{...meta,...more})).status,400)
  assert.equal((await send(['伪造图像文字'],picture,image)).status,400)
  assert.equal((await send(['','',''],meta,await sample('graph.pdf'))).status,400)
  assert.equal(db.files.size,0)
  const result=await send(['',''])
  assert.equal(result.status,201)
  const {file}=await result.json(),{id}=file
  const [a,b]=await Promise.all([requestPage(db,id,1),requestPage(db,id,2)])
  assert.ok(a.reviewKey&&b.reviewKey&&a.reviewKey!==b.reviewKey)
  const req={id,revision:1,position:2,reviewKey:b.reviewKey,method:'manual',confirmed:true,text:'手工核对的顶点'}
  const confirm=(patch={},who=user,origin=url,account=accountFor(who))=>db.request('confirmScan',{...req,...patch},who,origin,account)
  assert.equal((await confirm({},'')).status,401)
  assert.equal((await confirm({},'someone-else')).status,404)
  assert.equal((await confirm({},user,url,accountFor('wrong'))).status,403)
  assert.equal((await confirm({},user,'https://outside.invalid')).status,403)
  for(const patch of [{position:0},{position:3},{position:2.5},{position:401},{method:'claimed-ai'},
    {text:' '},{text:'\0'},{text:'a'.repeat(40001)},{confirmed:false},{confirmed:undefined},{textPages:2},{indexBytes:8},{digest:file.digest}])
    assert.equal((await confirm(patch)).status,400)
  for(const patch of [{position:1},{reviewKey:a.reviewKey},{revision:2}])assert.equal((await confirm(patch)).status,409)
  const realVerifier=db.env.verifyScanPdf
  delete db.env.verifyScanPdf
  assert.equal((await confirm({reviewKey:a.reviewKey})).status,409)
  assert.equal((await requestPage(db,id,2)).reviewKey,b.reviewKey)
  db.env.verifyScanPdf=async()=>false
  assert.equal((await confirm()).status,400)
  db.env.verifyScanPdf=realVerifier
  const [object,bytes]=[...db.files][0]
  db.files.set(object,Uint8Array.from(bytes,()=>0))
  assert.equal((await confirm()).status,503)
  db.files.set(object,bytes)
  db.store.prepare('UPDATE studyloop_materials SET index_bytes=? WHERE id=?').run(1400000,id)
  assert.equal((await confirm()).status,413)
  db.store.prepare('UPDATE studyloop_materials SET index_bytes=? WHERE id=?').run(file.indexBytes,id)
  assert.equal((await read(db,id,2)).text,'')
  assert.deepEqual(await find(db,'手工核对'),[])
  assert.deepEqual(await list(db),[file])
  const batch=db.env.DB.batch
  db.env.DB.batch=([write])=>batch([write,db.env.DB.prepare("UPDATE missing_synthetic_table SET test=0").bind()])
  const interrupted=await confirm()
  assert.ok(interrupted.status>=500)
  db.env.DB.batch=batch
  assert.equal((await read(db,id,2)).text,'')
  assert.deepEqual(await list(db),[file])
  assert.equal((await requestPage(db,id,2)).reviewKey,b.reviewKey)
  const both=await Promise.all([confirm(),confirm({text:'并发草稿'})])
  assert.deepEqual(both.map(x=>x.status).sort(),[200,409])
  const first=await both.find(x=>x.ok).json()
  assert.equal(first.file.revision,2)
  assert.equal(first.file.webSource.textPages,1)
  assert.ok(first.file.indexBytes>file.indexBytes)
  assert.equal((await requestPage(db,id,2)).reviewKey,undefined)
  assert.equal((await confirm({revision:2})).status,409)
  assert.equal((await read(db,id,2)).text,first.page.text)
  assert.equal((await read(db,id,1)).text,'')
  assert.equal((await call(db,mcpRead,{id,position:2},'someone-else')).isError,true)
  assert.deepEqual(await find(db,first.page.text,'someone-else'),[])
  const second=await confirm({revision:2,position:1,reviewKey:a.reviewKey,text:'另一页'})
  assert.equal(second.status,200)
  assert.equal((await second.json()).file.webSource.textPages,2)
  assert.deepEqual(Buffer.from(await (await db.request('original',{id})).arrayBuffer()),pdf)
  assert.equal(db.files.size,1)
  t.diagnostic('Wrong owner/origin, swapped page key, native/forged index, altered bytes, quota and unconfirmed writes refused. Concurrent confirmations: one 200 and one 409.')
})

// Compare the actual engine output to independent, typeset reference text.
// Whitespace is ignored, punctuation and case are counted. No confidence is inferred.
function compare(reference,actual){
  const clean=s=>Array.from(s.replace(/\s/gu,''))
  const a=clean(reference),b=clean(actual)
  let row=Array.from({length:b.length+1},(_,i)=>i)
  for(let i=1;i<=a.length;i++){
    const next=[i]
    for(let j=1;j<=b.length;j++)next.push(Math.min(next[j-1]+1,row[j]+1,row[j-1]+Number(a[i-1]!==b[j-1])))
    row=next
  }
  return {characters:a.length,edits:row[b.length],percent:+(row[b.length]*100/a.length).toFixed(2)}
}

test('桌面 · 两页扫描 PDF 与图片 → 真实离线 OCR → 逐页复核 → 搜索、MCP 引用和导出',{timeout:105000},async t=>{
  const db=localDb(),browser=await chrome()
  t.after(async()=>{await browser.close();db.close()})
  await mkdir(out,{recursive:true})
  const expected=JSON.parse(await sample('scan-text.json'))
  const p=await site(browser,db),external=[],errors=[],metrics=[],submissions=[]
  let fault=false
  await p.context().route(/^https?:\/\//i,route=>{
    if(new URL(route.request().url()).origin===url)return route.fallback()
    external.push(route.request().resourceType())
    return route.abort()
  })
  await p.addInitScript(()=>{
    let buffer=''
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{buffer=text},readText:async()=>buffer}})
  })
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))})
  p.on('request',r=>{
    if(r.headers()['content-type']==='application/json'&&r.url()===url+'/api/studyloop/materials'){
      const req=r.postDataJSON()
      if(req.action==='confirmScan')submissions.push(req.data.position)
    }
  })
  const record=[]
  await attachScanEngine(p,url,async(bytes,language)=>{
    if(fault)throw Error('synthetic engine failure')
    const r=await recognize(bytes,language)
    record.push(r)
    return r
  })
  const button=name=>p.getByRole('button',{name,exact:true})
  const field=name=>p.getByLabel(name,{exact:true})
  const dialog=p.locator('dialog')
  const editor=field('校对草稿')
  const verify=()=>dialog.getByRole('checkbox',{name:/我已对照/}).check()
  const shot=async name=>{
    await p.evaluate(()=>document.fonts.ready)
    await p.screenshot({path:out+'/'+name+'.png',animations:'disabled'})
  }
  const startScan=async(n,lang)=>{
    await click(p,'扫描识别')
    await dialog.getByRole('img').waitFor()
    if(lang==='en-US'){
      await dialog.getByRole('radio',{name:'英语'}).focus()
      await p.keyboard.press('Space')
    }
    await click(p,'识别本页')
    await dialog.getByRole('status').filter({hasText:'需复核'}).waitFor({timeout:25000})
    const r=record.at(-1)
    assert.equal(r.language,lang)
    assert.equal(r.text,await editor.inputValue())
    const result={sample:n===2?'PNG':'PDF '+(n+1),...r,...compare(expected[n],r.text)}
    metrics.push(result)
    await writeFile(out+'/measurements.json',JSON.stringify(metrics,null,2)+'\n')
    t.diagnostic(result.sample+' '+lang+' · '+result.edits+'/'+result.characters+' edit distance (excluding whitespace), CER '+result.percent+'%')
    assert.ok(await button('确认并加入索引').isDisabled())
    return r.text
  }
  const add=async(filename,title,fromSource=false)=>{
    if(!fromSource)await click(p,'上传资料')
    await dialog.locator('input[type=file]').setInputFiles({name:filename,buffer:await sample(filename),mimeType:filename.endsWith('pdf')?'application/pdf':'image/png'})
    await dialog.locator('.filename').waitFor()
    await field('资料名称').fill(title)
    await field('科目').fill('计算机基础')
    if(fromSource)await dialog.getByRole('checkbox',{name:/我已核实文件出处/}).check()
    await click(p,'添加到资料库')
    await p.locator('.viewer-title h2').filter({hasText:title}).waitFor({timeout:18000})
    await p.locator('.reader.loaded').waitFor()
    return (await list(db)).find(m=>m.title===title)
  }
  const confirmPage=async()=>{
    await verify()
    await click(p,'确认并加入索引')
    await dialog.waitFor({state:'hidden'})
    await button('查看校对文字').waitFor()
  }
  try{
    await p.goto(url+'/#home')
    await p.getByRole('navigation',{name:'快捷导航'}).getByRole('link',{name:'资料库'}).click()
    await click(p,'资料来源')
    await dialog.getByRole('radio',{name:'网盘'}).focus()
    await p.keyboard.press('Space')
    await field('来源名称').fill(source.name)
    await field('网盘分享页').fill('https://files.example.org/s/synthetic')
    await dialog.getByRole('checkbox',{name:/我有权使用此资料/}).check()
    await click(p,'保存来源')
    await click(p,'导入本地文件')
    const doc=await add('scan-notes.pdf','图论课堂手册',true)
    assert.equal(doc.webSource.textPages,0);assert.equal(doc.count,2)
    await click(p,'下一页')
    await p.locator('.reader.loaded canvas[aria-label*="第 2 页"]').waitFor()
    await p.locator('.scan-entry').filter({hasText:'第 2 页 · 未识别'}).waitFor()
    assert.equal(record.length,0)
    const zh=await startScan(1,'zh-Hans-CN')
    assert.match(zh,/队列|顶点|遍历/)
    await p.locator('.study-feedback .u435-t').first().waitFor({state:'detached'})
    assert.ok(await dialog.evaluate(d=>d.clientWidth>980&&d.scrollWidth<=d.clientWidth+1))
    await shot('01-chinese-draft')
    await click(p,'放大原件')
    assert.ok(await dialog.locator('.scan-paper .magnified').evaluate(d=>d.scrollWidth>d.clientWidth))
    await click(p,'显示全页')
    const proof='独立校对临时标记'
    await verify()
    await editor.fill(zh+'\n'+proof)
    assert.ok(await button('确认并加入索引').isDisabled())
    await click(p,'保留草稿并关闭')
    assert.deepEqual(submissions,[])
    assert.equal((await read(db,doc.id,2)).text,'')
    assert.deepEqual(await find(db,'顶点'),[])
    assert.deepEqual(await find(db,proof),[])
    await click(p,'上一页')
    await button('扫描识别').waitFor()
    await click(p,'扫描识别')
    assert.equal(await editor.inputValue(),'')
    await p.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    assert.ok(await button('扫描识别').evaluate(el=>el===document.activeElement))
    await p.goto(url+'/#materials/'+doc.id+'/2')
    await p.reload()
    await click(p,'继续校对')
    assert.equal(await editor.inputValue(),zh+'\n'+proof)
    await editor.fill(expected[1])
    await verify()
    await shot('02-confirm')
    await click(p,'确认并加入索引')
    await dialog.waitFor({state:'hidden'})
    await button('查看校对文字').waitFor()
    assert.deepEqual(submissions,[2])
    const [saved]=await list(db)
    assert.equal(saved.digest,doc.digest)
    assert.deepEqual(saved.webSource,{...doc.webSource,textPages:1})
    assert.equal((await read(db,doc.id,1)).text,'')
    await field('搜索资料').fill('广度优先遍历')
    await p.locator('.snippet').filter({hasText:'第 2 页'}).waitFor()
    await p.locator('.reader.loaded canvas[aria-label*="第 2 页"]').waitFor()
    await p.locator('.study-feedback .u435-t').first().waitFor({state:'detached'})
    await shot('03-hit')
    const [hit]=await find(db,'广度优先遍历')
    assert.equal(hit.id,doc.id);assert.equal(hit.position,2)
    const result=await read(db,doc.id,hit.position)
    assert.equal(result.text,expected[1])
    assert.deepEqual(result.citationOptions.map(c=>[c.type,c.position]),[['原题',2],['AI 改编',2]])
    assert.ok(!JSON.stringify(result).includes('reviewKey'))
    assert.deepEqual(await find(db,proof),[])
    await click(p,'对话引用')
    await click(p,'复制引用请求')
    const prompt=await p.evaluate(()=>navigator.clipboard.readText())
    assert.ok(prompt.includes(doc.id)&&prompt.includes('"position":2')&&!prompt.includes(proof))
    await shot('04-citation')
    await click(p,'关闭弹窗')
    await click(p,'清空筛选')
    await p.locator('.scan-entry').filter({hasText:'第 1 页 · 未识别'}).waitFor()
    assert.equal(await field('跳转位置').inputValue(),'1')
    assert.ok(await button('上一页').isDisabled())
    const en=await startScan(0,'en-US')
    assert.match(en,/path|edges/i)
    await editor.fill(expected[0]);await confirmPage()
    assert.equal((await read(db,doc.id,1)).text,expected[0])
    assert.equal((await read(db,doc.id,2)).text,expected[1])
    assert.equal((await list(db))[0].webSource.textPages,2)
    t.diagnostic('Upload via drive → p2: draft hidden after navigation and reload → confirmed search, prompt and MCP p2. P1 later confirmed, p2 unchanged.')

    const pic=await add('scan-queue.png','英文读书卡')
    await p.getByRole('radio',{name:'夜晚',exact:true}).click()
    await p.locator('html[data-theme=dark]').waitFor()
    const english=await startScan(2,'en-US')
    assert.match(english,/queue|item/i)
    assert.equal((await read(db,pic.id,1)).text,'')
    await p.locator('.study-feedback .u435-t').first().waitFor({state:'detached'})
    await shot('05-image-dark')
    await editor.fill(expected[2]);await confirmPage()
    const [picHit]=await find(db,'removes the oldest')
    assert.equal(picHit.id,pic.id);assert.equal(picHit.position,1)
    const imgReply=await call(db,mcpRead,{id:pic.id,position:1,includeImage:true})
    assert.equal(imgReply.structuredContent.text,expected[2])
    assert.equal(imgReply.content[1].data,image.toString('base64'))
    await click(p,'查看校对文字')
    assert.equal(await field('校对正文').inputValue(),expected[2])
    assert.equal(await dialog.getByRole('button',{name:'确认并加入索引'}).count(),0)
    await click(p,'返回原件')
    const [download]=await Promise.all([p.waitForEvent('download'),click(p,'导出全部')])
    const archive=unzipSync(await readFile(await download.path()))
    const manifest=strFromU8(archive['资料索引.json'])
    assert.ok(!/reviewKey|review_key|独立校对临时标记|files\.example\.org/.test(manifest))
    const {entries}=JSON.parse(manifest)
    const item=entries.find(e=>e.id===doc.id)
    assert.deepEqual(item.parts.map(part=>[part.position,part.reviewed,part.text]),[[1,'en-US',expected[0]],[2,'zh-Hans-CN',expected[1]]])
    assert.deepEqual(Buffer.from(archive[item.path]),pdf)
    assert.deepEqual(Buffer.from(archive[entries.find(e=>e.id===pic.id).path]),image)
    assert.deepEqual(submissions,[2,1,1])
    const native=await add('graph.pdf','原生文字对照')
    assert.ok((await read(db,native.id,1)).text)
    assert.equal(await p.locator('.scan-entry').count(),0)
    const fallback=await add('cache.png','手动复核示例')
    fault=true
    await click(p,'扫描识别');await click(p,'识别本页')
    await dialog.getByRole('alert').filter({hasText:'手工录入'}).waitFor()
    assert.equal((await read(db,fallback.id,1)).text,'')
    assert.equal(await editor.inputValue(),'')
    await shot('06-recovery')
    await editor.fill('地址如何划分？')
    await confirmPage()
    assert.equal((await read(db,fallback.id,1)).text,'地址如何划分？')
    assert.equal((await requestPage(db,fallback.id,1)).reviewed,'manual')
    assert.equal(db.files.size,4)
    assert.deepEqual(external,[]);assert.deepEqual(errors,[])
    assert.equal(record.length,3)
    t.diagnostic('Image text and original match, exported PDF and PNG byte-identical, native PDF protected. Deliberate engine failure → manual review. Zero external browser requests.')
  }catch(e){
    await p.screenshot({path:out+'/failure.png',animations:'disabled'})
    if(errors.length||external.length)t.diagnostic(JSON.stringify({errors,external}))
    throw e
  }
})
