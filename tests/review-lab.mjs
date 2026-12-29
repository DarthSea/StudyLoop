// Isolated .local origins, real compiled Worker + SQLite. Only the outer Apps host and
// the extra round-trip times are simulated. Never contact a hosted site or chat.
import assert from 'node:assert/strict'
import {drawSamples} from '../preview/review/images.mjs'
import {setTimeout as delay} from 'node:timers/promises'
import {accountFor,database,saveSet,call,session,user,data,rpc,url,worker,site,click,waitText} from './v3-fixture.mjs'
export const slow={upload:180,submit:220,'ui/message':80}
const host='https://studyloop-host.local'
const stamp=()=>performance.timeOrigin+performance.now()

// Browser timing is kept outside the application. Store only timestamps, phases and counts.
function observe(){
  const clock=()=>performance.timeOrigin+performance.now()
  const log=window.reviewLog={writes:[],reads:[],copies:[],status:[]}
  document.addEventListener('click',e=>{
    if(!log.start&&e.target.closest('button')?.textContent.trim()==='确认交卷')log.start=clock()
  },true)
  const put=IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put=function(value,key){
    if(log.start&&this.name==='state'&&key==='workspace'){
      const attempt=value.attempts.at(-1)
      if(attempt?.submittedAt){
        const item={phase:attempt.delivery?.phase,start:clock()}
        log.writes.push(item)
        this.transaction.addEventListener('complete',()=>{item.end=clock()})
      }
    }
    return put.apply(this,arguments)
  }
  const txs=new WeakMap(),get=IDBObjectStore.prototype.get
  IDBObjectStore.prototype.get=function(){
    if(log.start&&this.name==='images'){
      const tx=this.transaction
      if(!txs.has(tx)){
        const item={count:0,start:clock()}
        txs.set(tx,item);log.reads.push(item)
        tx.addEventListener('complete',()=>{item.end=clock()})
      }
      txs.get(tx).count++
    }
    return get.apply(this,arguments)
  }
  const decode=HTMLImageElement.prototype.decode,encode=HTMLCanvasElement.prototype.toDataURL
  HTMLImageElement.prototype.decode=async function(){
    if(!log.start)return decode.apply(this,arguments)
    const start=clock()
    try{return await decode.apply(this,arguments)}
    finally{log.copies.push({type:'decode',start,end:clock()})}
  }
  HTMLCanvasElement.prototype.toDataURL=function(type,quality){
    const start=clock()
    try{return encode.apply(this,arguments)}
    finally{if(log.start&&type==='image/jpeg'&&quality===.87)log.copies.push({type:'jpeg',start,end:clock()})}
  }
  new MutationObserver(()=>{
    if(!log.start)return
    const bar=document.querySelector('.review-bar')
    if(!bar)return
    const s=bar.querySelector('[role=status]')?.innerText
    if(s&&s!==log.status.at(-1))log.status.push(s)
    if(!log.ready&&[...bar.querySelectorAll('button')].some(b=>b.textContent.trim()==='复制批改请求'&&!b.disabled))
      log.ready=clock()
  }).observe(document,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['disabled']})
}

async function openPanel(browser,db,options,run){
  const context=await browser.newContext({locale:'zh-CN',viewport:{width:1440,height:900}})
  const page=await context.newPage()
  page.setDefaultTimeout(8500)
  const uri=(await rpc(db,'tools/list')).tools.find(t=>t.name==='open_studyloop')._meta.ui.resourceUri
  const resource=(await rpc(db,'resources/read',{uri})).contents[0]
  const launch=await call(db,'open_studyloop',{examId:data.exam.id},user,options.launchSession)
  if(options.legacy)delete launch._meta.studyloop.singleImageSubmit
  await page.exposeFunction('relay',async({method,params})=>{
    if(method==='ui/initialize')return {hostCapabilities:{serverTools:{},message:options.canMessage===false?{}:{text:{},image:{}}},
      hostContext:{displayMode:'inline',availableDisplayModes:['inline','fullscreen']}}
    if(method==='ui/notifications/initialized')return launch
    if(method==='tools/call'){
      const next=()=>call(db,params.name,params.arguments,user,options.toolSession)
      if(params.name!=='studyloop_workspace')return next()
      return run(params.arguments.request,next)
    }
    if(method==='ui/message')return run({action:method,...params},()=>({}))
    if(method==='ui/request-display-mode')return {mode:params.mode}
    return {}
  })
  const shell='<!doctype html><style>body{margin:0}iframe{width:100vw;height:100vh;display:block;border:none}</style>'+
    '<script>addEventListener("message",async e=>{'+
    'if(e.origin!=="'+url+'"||![...document.querySelectorAll("iframe")].some(f=>f.contentWindow===e.source)||e.data?.jsonrpc!=="2.0")return;'+
    'const {method,id,params}=e.data;try{const result=await relay({method,params});'+
    'if(method==="ui/notifications/initialized")e.source.postMessage({jsonrpc:"2.0",method:"ui/notifications/tool-result",params:result},e.origin);'+
    'else if(id!=null&&!result?.drop)e.source.postMessage({jsonrpc:"2.0",id,result},e.origin)'+
    '}catch(err){e.source.postMessage({jsonrpc:"2.0",id,error:{message:String(err)}},e.origin)}})</script>'+
    '<iframe name="panel" src="'+url+'/panel"></iframe>'
  await context.route('**/*',route=>{
    const address=route.request().url()
    if(address===host+'/'||address===url+'/panel')
      return route.fulfill({contentType:'text/html; charset=utf-8',body:address===host+'/'?shell:resource.text})
    return route.abort()
  })
  return {page,link:host+'/'}
}

export async function lab(browser,settings={}){
  const options={mode:'site',delays:{},launchSession:session,toolSession:session,...settings}
  const db=database(),events=[],errors=[]
  const saved=await saveSet(db)
  assert.equal(saved.isError,false)
  const panel=options.mode==='panel'
  async function run(request,proceed){
    const {action}=request
    const item={action,start:stamp(),request}
    events.push(item)
    try{
      const ms=options.delay?.(item,events)??options.delays[action]??0
      if(ms)await delay(ms)
      const forced=await options.before?.(item,events)
      const response=forced??await proceed()
      return await options.after?.(item,response,events)??response
    }finally{item.end=stamp()}
  }
  const siteIntercept=async(route,req)=>{
    if(options.legacy&&req.url()===url+'/api/studyloop/desktop'&&req.method()==='GET'){
      await route.fulfill({json:{account:accountFor(user)}})
      return true
    }
    if(!req.url().endsWith('/api/studyloop/review'))return false
    const response=await run(req.postDataJSON(),async()=>{
      const headers=new Headers(req.headers())
      headers.set('oai-authenticated-user-id',user)
      const r=await worker.fetch(new Request(req.url(),{method:req.method(),headers,body:req.postDataBuffer()}),db.env)
      return {status:r.status,json:await r.json()}
    })
    await route.fulfill({status:response.status,json:response.json})
    return true
  }
  const {page,link}=panel?await openPanel(browser,db,options,run):{page:await site(browser,db,siteIntercept),link:saved.structuredContent.url}
  const close=async()=>{await page.context().close();db.close();assert.deepEqual(errors,[])}
  try{
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',r=>{
      const target=new URL(r.request().url()).origin
      if(target===url||panel&&target===host)return r.fallback()
      errors.push('Unexpected external origin');return r.abort()
    })
    await page.addInitScript(observe)
    await page.goto(link)
    const p=panel?page.frame({name:'panel'}):page
    await click(p,'进入答题')
    await p.getByRole('button',{name:/第 4 题，/}).waitFor()
    await p.locator('body').press('b')
    await waitText(p,'已自动保存')
    await p.getByRole('button',{name:/第 4 题，/}).click()
    await click(p,'键盘')
    await p.getByLabel('小问 a 答案',{exact:true}).fill('合成验收。各顶点度为 3，6 × 3 ÷ 2 = 9。')
    await waitText(p,'已自动保存')
    const list=name=>events.filter(e=>e.action===name)
    const state=()=>p.evaluate(async()=>{
      const [{name}]=await indexedDB.databases()
      const connection=await new Promise(ok=>{const r=indexedDB.open(name);r.onsuccess=()=>ok(r.result)})
      const tx=connection.transaction(['state','images'])
      const s=tx.objectStore('state').get('workspace'),images=tx.objectStore('images').getAll()
      await new Promise(ok=>{tx.oncomplete=ok})
      connection.close()
      return {attempt:s.result.attempts.at(-1),images:images.result}
    })
    const submit=async()=>{
      await click(p,'交卷')
      assert.equal(await p.locator('.sync-consent input').isChecked(),true)
      await click(p,'确认交卷')
    }
    return {db,options,events,list,errors,page,p,panel,state,submit,close}
  }catch(e){await close();throw e}
}

// Distinct programmatically drawn pen traces. One large, textured PNG exercises
// the original JPEG copy path. Other images should remain byte-for-byte identical.
export async function attach(lab,count,large=true){
  if(!count)return []
  const {p}=lab
  const imgs=await p.evaluate(drawSamples,{count,large})
  if(large)assert.ok(imgs[0].source.length>620000&&imgs[0].copy.length<620000)
  for(let group=0;group<Math.min(count,4);group++){
    const files=imgs.flatMap(({source},i)=>i%4===group?[{name:'ink-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(source.split(',')[1],'base64')}]:[])
    const row=p.locator('.sub-question').nth(group)
    await row.locator('input[type=file]').setInputFiles(files)
    await row.getByAltText(files.at(-1).name,{exact:true}).waitFor()
    await waitText(p,'已自动保存')
  }
  return imgs
}

export async function verifyCopies(lab,imgs){
  const {db,state,list}=lab
  const {attempt,images}=await state()
  const id=attempt.id
  assert.deepEqual(attempt.answers.q1.selected,['B'])
  assert.match(attempt.answers.q4.parts.a.text,/合成验收/)
  const saved=db.store.prepare('SELECT grading_id,payload FROM studyloop_submissions WHERE owner_id=? AND attempt_id=?').get(user,id)
  assert.ok(saved)
  assert.equal(saved.grading_id,attempt.delivery.gradingId)
  const record=JSON.parse(saved.payload)
  assert.equal(record.id,id)
  assert.deepEqual(record.answers.q1,attempt.answers.q1)
  for(const part of data.exam.questions[3].parts)
    assert.deepEqual(record.answers.q4.parts[part.id],attempt.answers.q4.parts[part.id]??{text:'',images:[]})
  const refs=Object.values(record.answers.q4.parts).flatMap(part=>part.images)
  assert.equal(refs.length,imgs.length)
  assert.equal(images.length,imgs.length)
  const rows=db.store.prepare('SELECT image_id,data_url FROM studyloop_answer_images WHERE owner_id=? AND attempt_id=?').all(user,id)
  assert.equal(rows.length,imgs.length)
  for(const ref of refs){
    const img=imgs[Number(ref.name.match(/\d+/)[0])]
    assert.ok(images.find(r=>r.id===ref.id)?.dataUrl===img.source,'original file must not change')
    const cloud=rows.find(r=>r.image_id===ref.id)?.data_url
    assert.ok(cloud===img.copy,'wrong or altered grading copy for '+ref.name)
    assert.ok(cloud.length<=620000&&Buffer.from(cloud.split(',')[1],'base64').length<=600000)
  }
  const submit=list('submit').at(-1)
  assert.ok(list('upload').every(e=>e.end<=submit.start),'must wait for every receipt')
  if(lab.panel&&list('ui/message').length){
    const msg=list('ui/message')[0]
    assert.ok(msg.start>=submit.end,'message before submit confirmation')
    assert.equal(msg.request.role,'user')
    const text=msg.request.content[0].text
    assert.ok(text.includes('attemptId='+id)&&text.includes('gradingId='+saved.grading_id))
  }
  return {id,gradingId:saved.grading_id,refs}
}

function elapsed(stage){return stage.end-stage.start}
const sumMs=stages=>Math.round(stages.reduce((n,s)=>n+elapsed(s),0))
export async function timed(lab,imgs){
  const {p,panel,list}=lab
  await lab.submit()
  await waitText(p,panel?'已请求批改，等待回执':'答卷已同步')
  await p.getByRole('button',{name:'复制批改请求',exact:true}).waitFor()
  const m=await p.evaluate(()=>window.reviewLog)
  const start=m.start,writes=m.writes.filter(w=>w.end),uploads=list('upload'),submit=list('submit')[0],message=list('ui/message')[0]
  const {id,gradingId}=await verifyCopies(lab,imgs)
  if(panel)assert.equal(list('ui/message').length,1)
  else{
    await click(p,'复制批改请求')
    const text=await p.evaluate(()=>navigator.clipboard.readText())
    assert.ok(text.includes('attemptId='+id)&&text.includes('gradingId='+gradingId)&&text.includes('get_studyloop_submission'))
  }
  const inline=submit.request.image?1:0
  assert.equal(uploads.length+inline,imgs.length)
  if(inline)assert.ok(Buffer.byteLength(JSON.stringify(submit.request))<=600000)
  assert.equal(list('submit').length,1)
  const ready=panel?message.start:m.ready
  assert.ok(ready>=submit.end-2)
  return {
    mode:lab.options.mode,count:imgs.length,inline,ready:Math.round(ready-start),local:Math.round(writes[0].end-start),
    writes:writes.map(s=>s.phase).join('/'),writeMs:sumMs(writes),
    readTx:m.reads.length,readMs:sumMs(m.reads.filter(r=>r.end)),copyMs:sumMs(m.copies),
    uploadsMs:uploads.length?Math.round(Math.max(...uploads.map(r=>r.end))-uploads[0].start):0,
    concurrent:Math.max(0,...uploads.map(a=>uploads.filter(b=>b.start<=a.start&&b.end>a.start).length)),
    submitMs:Math.round(elapsed(submit)),hostMs:message?Math.round(elapsed(message)):0,
    done:Math.round(m.ready-start)
  }
}
