import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {strFromU8,unzipSync} from 'fflate'
import {url,user,accountFor,chrome,site,click,call} from './v3-fixture.mjs'
import {materialEnv,pack} from './material-env.mjs'
import {sourceSite,storedSite,fileReference,identity} from '../src/learning/webSource.ts'

const id=crypto.randomUUID(),base={id,name:'松林讲义',disabled:false}
const host='https://files.example.org',drive=host+'/s/math-demo'
const magnet='magnet:?xt=urn:btih:'+'0123456789abcdef'.repeat(2)+'01234567'
const marker='https://tracker.invalid/LOCAL-ONLY-FIXTURE'
const seed=Buffer.from('d8:announce'+marker.length+':'+marker+'4:infod4:name8:demo.txtee')
const sha256=createHash('sha256').update(seed).digest('hex')
const seedName='fictional-local-only.torrent'
const sample=filename=>readFile(new URL('./fixtures/'+filename,import.meta.url))
const labels={drive:'松林讲义',magnet:'青禾读书组',torrent:'纸舟图集'}
const out='.test-results/source-references'
const read='read_studyloop_material',search='search_studyloop_materials'

test('入口约束 · 旧收藏、纯分享页、单一磁力标识与摘要',t=>{
  const legacy={...base,url:'https://courses.example.org',note:'密码学基础',search:'https://courses.example.org/search?q={query}'}
  const old=sourceSite.parse(legacy)
  assert.equal(old.kind,'web')
  assert.equal(fileReference(old,old.url,old.note).note,legacy.note)
  for(const url of [drive,drive+'?pwd=demo',host+'/courses?sign=demo',host+'/search?%70wd=demo']){
    const saved=storedSite.parse({...legacy,url,search:''})
    assert.equal(saved.kind,'web')
    assert.equal(sourceSite.safeParse({...legacy,url,search:''}).success,false)
    assert.throws(()=>fileReference(old,url,''))
  }
  assert.equal(sourceSite.safeParse({...legacy,search:legacy.search+'&pwd=demo'}).success,false)
  const share=url=>({...base,kind:'drive',url})
  const bad=['javascript:alert(1)','file:///demo','data:text/plain,sample','http://files.example.org/s/book',
    'https://user:pw@files.example.org/s/test','https://@files.example.org/s/test','https://localhost/s/test',
    'https://127.1/s/test','https://192.168.1.1/s/test','https://[::1]/s/test','https://0x7f000001/s/test',
    'https://127.0.0.1.nip.io/s/test','https://internal.local/s/test','https://site.example.org:9001/s/test',
    host+'/download/demo',host+'/folder/../s/book',host+'/s/abc/extra',host+'/s/%61bc',host+'/s/sign-demo',
    drive+'?pwd=sample',drive+'?X-Amz-Signature=demo',drive+'?foo=bar',drive+'#code',drive+' 提取码 0000',drive+'\nextra']
  for(const url of bad)assert.ok(!sourceSite.safeParse(share(url)).success,url)
  for(const path of ['/s/abc','/t/a_1','/share/id-2','/drive/folders/abc','/file/d/book-1/view'])
    assert.ok(sourceSite.safeParse(share(host+path)).success)
  assert.equal(identity(sourceSite.parse(share(drive+'/'))),identity(sourceSite.parse(share(drive))))
  const malformed=['http://example.org/',magnet.slice(0,-1),magnet+'a',magnet.slice(0,-1)+'g',
    magnet+'&tr='+marker,magnet+'&dn=notes',magnet+'&'+magnet.slice(8),magnet+'#tag',magnet+'\nnotes',magnet.replace('btih','btmh')]
  for(const value of malformed)assert.ok(!sourceSite.safeParse({...base,kind:'magnet',magnet:value}).success)
  for(const item of [share(drive),{...base,kind:'magnet',magnet:magnet.toUpperCase()},{...base,kind:'torrent',sha256}]){
    const parsed=sourceSite.parse(item)
    assert.deepEqual(fileReference(parsed,drive,marker),{id,name:base.name,kind:item.kind,confirmed:true})
    assert.throws(()=>fileReference({...parsed,disabled:true},drive,marker))
    for(const patch of [{passcode:'example'},{note:marker},{name:magnet},{name:drive},{name:'提取码 1234'},{name:'口令 1234'}])
      assert.ok(!sourceSite.safeParse({...item,...patch}).success)
  }
  assert.ok(!sourceSite.safeParse({...base,kind:'torrent',sha256:'not-a-digest'}).success)
  t.diagnostic('Legacy websites readable. Share links, pwd, sign and encoded credentials cannot be added using the generic website form')
  t.diagnostic(bad.length+' unsafe share targets and '+malformed.length+' malformed magnets refused; 5 share paths and legacy HTTPS accepted')
})

test('Worker · 仅接收确认过的出处快照，拒收链接、种子、摘要、伪造索引与越权',async t=>{
  const db=materialEnv()
  t.after(db.close)
  const pdf=await sample('graph.pdf')
  const ref={id,kind:'drive',name:base.name,confirmed:true}
  const meta={title:'图论讲义',subject:'离散数学',chapter:'图论',kind:'讲义',year:'2026',filename:'graph.pdf',format:'PDF',mime:'application/pdf'}
  const send=(patch={},who=user,account=accountFor(who),bytes=pdf,filename=meta.filename)=>db.request('upload',
    pack(bytes,{...meta,filename,webSource:{...ref,...patch}},['摘录']),who,url,account)
  for(const patch of [{url:drive},{password:'0000'},{magnet,kind:'magnet'},{sha256,kind:'torrent'},
    {kind:'torrent',tracker:marker},{name:drive},{name:magnet},{name:sha256},{name:'口令 0000'},{textPages:1},{confirmed:false},{kind:'bt'}]){
    assert.equal((await send(patch)).status,400)
  }
  for(const url of [drive,drive+'?pwd=demo',host+'/courses?sign=demo']){
    const webSource={id,url,note:'',name:'普通网站',confirmed:true}
    assert.equal((await db.request('upload',pack(pdf,{...meta,webSource},['摘录']))).status,400)
  }
  assert.equal((await send({},'')).status,401)
  assert.equal((await send({},user,accountFor('other'))).status,403)
  for(const filename of [seedName,'renamed.pdf'])assert.equal((await send({},user,accountFor(user),seed,filename)).status,400)
  assert.equal(db.files.size,0)
  const r=await send()
  assert.equal(r.status,201)
  const {file}=await r.json()
  assert.deepEqual(file.webSource,{...ref,textPages:1})
  assert.equal((await send({kind:'torrent',id:crypto.randomUUID()})).status,409)
  assert.equal((await db.request('original',{id:file.id},'other')).status,404)
  assert.equal((await call(db,read,{id:file.id,position:1},'other')).isError,true)
  assert.equal(db.files.size,1)
  t.diagnostic('No invalid file stored; one accepted file; cross-source duplicate 409, other-account read denied')
})

test('浏览器 · 登记 → 手动导入三类原件 → 检索引用与导出 → 保留出处',{timeout:75000},async t=>{
  const db=materialEnv(),browser=await chrome()
  t.after(async()=>{await browser.close();db.close()})
  await mkdir(out,{recursive:true})
  const p=await site(browser,db)
  const errors=[],opened=[],received=[],uploads=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,130))})
  p.on('request',req=>{
    if(!req.url().startsWith(url+'/'))return
    received.push(Buffer.from(req.url()))
    const body=req.postDataBuffer()
    if(body)received.push(body)
    if(req.headers()['content-type']==='application/octet-stream')uploads.push(body)
  })
  // Fulfil only the synthetic document locally. No network access or OS clipboard.
  await p.context().route(/^https?:\/\//i,async route=>{
    const req=route.request()
    if(new URL(req.url()).origin===url)return route.fallback()
    opened.push({url:req.url(),headers:await req.allHeaders()})
    if(req.url()!==drive||req.resourceType()!=='document')return route.abort()
    await route.fulfill({status:200,contentType:'text/html',body:'<title>Local fixture</title>Example only'})
  })
  await p.addInitScript(()=>{
    let text=''
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{text=s},readText:async()=>text}})
  })
  const dialog=p.locator('dialog'),field=name=>p.getByLabel(name,{exact:true})
  const button=name=>p.getByRole('button',{name,exact:true})
  const radio=name=>dialog.getByRole('radio',{name,exact:true}).focus().then(()=>p.keyboard.press('Space'))
  const key='studyloop:sources:1:'+accountFor(user)
  const state=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)??'[]'),key)
  const files=async()=>(await (await db.request('list',{})).json()).files
  const clip=()=>p.evaluate(()=>navigator.clipboard.readText())
  const card=type=>dialog.locator('.source-card').filter({hasText:labels[type]})
  const manager=()=>click(p,'资料来源')
  const confirm=async()=>{
    assert.ok(await button('保存来源').isDisabled())
    await dialog.getByRole('checkbox',{name:/我有权使用此资料/}).check()
    assert.ok(await button('保存来源').isEnabled())
    await click(p,'保存来源')
  }
  const shot=async name=>{
    await p.evaluate(()=>document.fonts.ready)
    await p.locator('.study-feedback .u435-t').first().waitFor({state:'detached'})
    await p.screenshot({path:out+'/'+name+'.png',animations:'disabled'})
  }
  const noSourceContent=values=>{
    for(const v of values){
      const bytes=Buffer.isBuffer(v)?v:Buffer.from(JSON.stringify(v))
      for(const needle of [host,magnet,magnet.slice(-40),sha256,seedName,marker,'LOCAL-ONLY-FIXTURE'])
        assert.ok(!bytes.includes(needle),'Private local reference escaped into an upload, response or export')
    }
  }
  const setSeed=(buffer=seed,name=seedName)=>field('选择种子文件').setInputFiles({name,mimeType:'application/octet-stream',buffer})
  const start=async(type,kind)=>{
    await click(p,'添加来源');await radio(kind);await field('来源名称').fill(labels[type])
  }
  const attach=async(type,filename,title)=>{
    await card(type).getByRole('button',{name:'导入本地文件'}).click()
    assert.equal(await dialog.locator('.source-attach input').count(),0)
    assert.ok((await dialog.locator('.source-attach').innerText()).includes(labels[type]))
    await dialog.locator('input[type=file]').setInputFiles({name:filename,mimeType:'application/octet-stream',buffer:await sample(filename)})
    await dialog.locator('.filename').waitFor()
    await field('资料名称').fill(title)
    await field('科目').fill('计算机基础')
    assert.ok(await button('添加到资料库').isDisabled())
    await p.getByRole('checkbox',{name:/我已核实文件出处/}).check()
  }
  const add=async(type,filename,title)=>{
    await attach(type,filename,title)
    if(type==='drive'){await dialog.locator('.u432.is-done').waitFor();await shot('03-manual')}
    await click(p,'添加到资料库')
    await p.locator('.viewer-title h2').filter({hasText:title}).waitFor({timeout:15000})
    await p.locator('.reader.loaded').waitFor()
    await p.locator('.origin-line').filter({hasText:labels[type]}).waitFor()
    assert.equal(await p.locator('.origin-line a').count(),0)
    const file=(await files()).find(f=>f.title===title)
    const entry=(await state()).find(s=>s.kind===type)
    assert.deepEqual(file.webSource,{id:entry.id,name:entry.name,kind:type,confirmed:true,textPages:file.webSource.textPages})
    return file
  }
  try{
    await p.goto(url+'/#home')
    await p.getByRole('navigation',{name:'快捷导航'}).getByRole('link',{name:'资料库'}).click()
    await button('上传资料').waitFor()
    assert.equal(await button('BYR Docs 真题').count(),0)
    await manager()
    await field('来源名称').fill(labels.drive)
    await field('原站网址').fill(drive+'?pwd=sample')
    await click(p,'保存来源')
    await dialog.getByRole('alert').filter({hasText:'网盘'}).waitFor()
    assert.deepEqual(await state(),[])
    await radio('网盘')
    for(const address of [drive+'?pwd=sample',host+'/download/demo','http://example.org/s/book']){
      await field('网盘分享页').fill(address)
      await confirm()
      await dialog.getByRole('alert').waitFor()
      assert.deepEqual(await state(),[])
    }
    await field('网盘分享页').fill(drive)
    await shot('01-drive')
    await confirm()
    await card('drive').waitFor()
    await start('magnet','磁力')
    await field('磁力链接').fill(magnet+'&tr='+marker)
    await confirm()
    await dialog.getByRole('alert').filter({hasText:'BTIH'}).waitFor()
    await field('磁力链接').fill(magnet.toUpperCase())
    await shot('01-magnet')
    await confirm()
    await card('magnet').waitFor()
    await start('torrent','种子')
    for(const [body,name] of [[seed,'demo.txt'],[Buffer.alloc(0),seedName],[Buffer.alloc(2097153),seedName],
      [Buffer.from('d4:infodee'),seedName],[Buffer.from('d4:infod3:a'),seedName],[Buffer.concat([seed,seed]),seedName]]){
      await setSeed(body,name)
      await dialog.getByRole('alert').waitFor()
      assert.ok(await button('保存来源').isDisabled())
    }
    await setSeed()
    await dialog.getByRole('status').filter({hasText:sha256.slice(0,8)}).waitFor()
    await shot('02-marker')
    await confirm()
    await card('torrent').waitFor()
    const sites=await state()
    assert.equal(sites.length,3)
    assert.deepEqual(sites.map(s=>s.kind),['torrent','magnet','drive'])
    assert.deepEqual(sites[0],{id:sites[0].id,kind:'torrent',name:labels.torrent,sha256,disabled:false})
    assert.equal(sites[1].magnet,magnet)
    assert.equal(sites[2].url,drive)
    const storage=await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))
    for(const str of [seedName,marker,'pwd=sample','LOCAL-ONLY-FIXTURE','&tr='])assert.ok(!storage.includes(str))
    await p.reload();await manager()
    assert.equal(await dialog.getByText('仅本机登记 · 未入库，AI 无法检索').count(),3)
    assert.equal(await dialog.locator('a').count(),1)
    assert.equal(await clip(),'')
    assert.equal(opened.length,0)
    assert.equal(db.files.size,0)
    assert.equal(uploads.length,0)
    assert.deepEqual((await call(db,search,{})).structuredContent.results,[])
    for(const s of sites)assert.equal((await call(db,read,{id:s.id,position:1})).isError,true)
    await shot('02-local')
    await click(p,'复制磁力链接')
    assert.equal(await clip(),magnet)
    await click(p,'复制摘要')
    assert.equal(await clip(),sha256)
    assert.equal(opened.length,0)
    const [popup]=await Promise.all([p.waitForEvent('popup'),dialog.getByRole('link',{name:'打开分享页'}).click()])
    await popup.waitForLoadState()
    assert.ok(await popup.evaluate(()=>window.opener===null))
    await popup.close()
    assert.equal(opened.length,1)
    assert.equal(opened[0].url,drive)
    for(const h of ['cookie','authorization','referer','oai-authenticated-user-id','x-studyloop-account'])assert.equal(opened[0].headers[h],undefined)
    const other=await site(browser,db,undefined,'different-user')
    await other.addInitScript(({key,sites})=>localStorage.setItem(key,JSON.stringify(sites)),{key,sites})
    await other.goto(url+'/#materials');await click(other,'资料来源')
    assert.equal(await other.getByLabel('来源名称',{exact:true}).inputValue(),'')
    assert.equal(await other.locator('.source-card').count(),0)
    await other.context().close()
    for(const [type,kind] of [['drive','网盘'],['magnet','磁力'],['torrent','种子']]){
      await start(type,kind)
      if(type==='drive')await field('网盘分享页').fill(drive+'/')
      if(type==='magnet')await field('磁力链接').fill(magnet)
      if(type==='torrent'){
        await setSeed(seed,'renamed.torrent')
        await dialog.getByRole('status').filter({hasText:'已在本机生成'}).waitFor()
      }
      await confirm()
      await dialog.getByRole('alert').filter({hasText:'已经登记'}).waitFor()
      await click(p,'取消')
    }
    assert.deepEqual(await state(),sites)
    t.diagnostic('3 local references, 3 duplicate blocks, 6 invalid marker files; 0 uploads, 0 MCP hits. Only the explicit share click reached the local stub')

    const pdf=await add('drive','graph.pdf','图论练习讲义')
    assert.ok(pdf.webSource.textPages>=2)
    await field('搜索资料').fill('三角形')
    await p.locator('.snippet').filter({hasText:'第 2 页'}).waitFor()
    await p.locator('.reader.loaded canvas[aria-label*="第 2 页"]').waitFor()
    await shot('04-text')
    await click(p,'对话引用');await click(p,'复制引用请求')
    const instruction=await clip()
    assert.ok(instruction.includes(pdf.id)&&instruction.includes('"position":2'))
    await click(p,'关闭弹窗')
    await click(p,'清空筛选')
    await manager()
    await attach('magnet','graph.pdf','同一文件')
    await click(p,'添加到资料库')
    await dialog.getByRole('alert').filter({hasText:'相同原件'}).waitFor()
    assert.equal(uploads.length,1)
    assert.deepEqual(await files(),[pdf])
    await click(p,'关闭弹窗');await manager()
    const word=await add('magnet','tree.docx','二叉树笔记')
    assert.ok(word.webSource.textPages>0)
    await manager()
    const image=await add('torrent','cache.png','缓存地址图示')
    assert.equal(image.webSource.textPages,0)
    assert.equal(uploads.length,3)
    assert.equal(db.files.size,3)
    const responses=[]
    for(const [file,query,position] of [[pdf,'三角形',2],[word,'先序遍历',1]]){
      const result=await call(db,search,{query})
      const [hit]=result.structuredContent.results
      assert.equal(hit.id,file.id);assert.equal(hit.position,position)
      const page=await call(db,read,{id:hit.id,position})
      assert.ok(page.structuredContent.text.includes(query))
      assert.equal(page.structuredContent.citationOptions[0].position,position)
      assert.deepEqual(page.structuredContent.citationOptions.map(x=>x.type),['原题','AI 改编'])
      responses.push(result,page)
    }
    const blank=await call(db,read,{id:image.id,position:1})
    assert.equal(blank.structuredContent.text,'')
    assert.match(blank.structuredContent.note,/没有文字层/)
    assert.equal(blank.content.length,1)
    responses.push(blank)
    for(const site of sites){
      assert.deepEqual((await call(db,search,{query:site.name})).structuredContent.results,[])
      assert.ok(!JSON.stringify(responses).includes(site.id))
    }
    assert.deepEqual((await call(db,search,{},'different-user')).structuredContent.results,[])
    const [download]=await Promise.all([p.waitForEvent('download'),click(p,'导出全部')])
    const bundle=unzipSync(await readFile(await download.path()))
    const index=JSON.parse(strFromU8(bundle['资料索引.json']))
    assert.equal(index.entries.length,3)
    for(const file of [pdf,word,image]){
      const entry=index.entries.find(x=>x.webSource.id===file.webSource.id)
      assert.deepEqual(entry.webSource,file.webSource)
      assert.deepEqual(Buffer.from(bundle[entry.path]),await sample(file.filename))
    }
    noSourceContent([...received,instruction,responses,index,...Object.values(bundle).map(b=>Buffer.from(b)),await files()])
    t.diagnostic('3 confirmed uploads only. PDF page 2, DOCX section 1 and image without OCR; no local URI, digest, seed filename or marker in requests, MCP, citation or exported files')
    await p.getByRole('radio',{name:'夜晚',exact:true}).click()
    await p.locator('html[data-theme=dark]').waitFor()
    await manager()
    await card('drive').getByText('已入库 · AI 可检索正文').waitFor()
    await card('magnet').getByText('已入库 · AI 可检索正文').waitFor()
    await card('torrent').getByText('已入库 · 无文字索引').waitFor()
    await shot('05-sources-dark')
    await click(p,'编辑来源 '+labels.magnet)
    await dialog.getByRole('switch',{name:'标记为失效'}).focus()
    await p.keyboard.press('Space')
    await click(p,'保存来源')
    await card('magnet').getByRole('status').waitFor()
    assert.equal(await card('magnet').locator('.source-actions').count(),0)
    await click(p,'移除来源 '+labels.torrent);await click(p,'确认移除')
    await p.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    assert.ok(await button('资料来源').evaluate(b=>document.activeElement===b))
    await p.reload()
    await p.locator('.file-row').filter({hasText:image.title}).first().click()
    await p.locator('.origin-line').filter({hasText:'本机无此入口'}).waitFor()
    assert.deepEqual((await files()).find(f=>f.id===image.id),image)
    assert.equal(db.files.size,3)
    assert.equal(opened.length,1)
    assert.deepEqual(errors,[])
    t.diagnostic('Account separated. Disable actions, remove marker and reload retain original provenance and all 3 files')
  }catch(e){await p.screenshot({path:out+'/failure.png',animations:'disabled'});throw e}
})
