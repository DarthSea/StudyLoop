import test from 'node:test'
import assert from 'node:assert/strict'
import {database,baseline,migration,call,saveSet,rpc,workspace,accountFor,worker,data,url,user,session} from './v3-fixture.mjs'

const now='2026-12-24T01:00:30.000Z'
const ids={attemptId:'a-003',gradingId:'g-003'}
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO3kAAAAASUVORK5CYII='
const ok=r=>{assert.equal(r.isError,false,JSON.stringify(r.content).slice(0,450));return r}
const bad=(r,re)=>{assert.equal(r.isError,true,JSON.stringify(r.content).slice(0,260));if(re)assert.match(r.content[0].text,re)}
const changed=(value,fn)=>{const o=structuredClone(value);fn(o);return o}
const fresh=t=>{const db=database();t.after(db.close);return db}
async function sample(t,thread=session){
  const db=fresh(t)
  const saved=ok(await saveSet(db,data,thread))
  const snapshot=saved._meta.studyloop.set
  const answers=Object.fromEntries(snapshot.exam.questions.map(q=>[q.id,{text:'',images:[],marked:false,selected:[],
    parts:Object.fromEntries(q.parts.map(p=>[p.id,{text:'',images:[]}]))}]))
  answers.q4.parts.a.text='度数均为3，有9条边。'
  const attempt={id:ids.attemptId,examId:snapshot.exam.id,snapshot,answers,mode:'practice',startedAt:now,submittedAt:now,updatedAt:now,elapsedMs:0}
  const submit={action:'submit',attempt,gradingId:ids.gradingId}
  const grade={type:'GradingResult',schemaVersion:1,subjectId:snapshot.subject.id,examId:snapshot.exam.id,...ids,
    results:snapshot.exam.questions.map(q=>({questionId:q.id,score:q.id==='q4'?4:0,parts:q.parts.map(p=>({id:p.id,score:p.id==='a'?4:0}))}))}
  return {db,submit,grade}
}
const read=(db,args=ids,who=user,thread=session)=>call(db,'get_studyloop_submission',args,who,thread)
const save=(db,grade,who=user,thread=session)=>call(db,'save_studyloop_grade',{grade},who,thread)
const count=(db,table)=>db.store.prepare('SELECT count(*) AS c FROM studyloop_'+table).get().c

test('迁移保留既有导入、序号和约束，旧试卷不虚构来源',async t=>{
  const db=database(':memory:',false);t.after(db.close)
  const old=fresh(t)
  const payload=JSON.stringify(ok(await saveSet(old))._meta.studyloop.set)
  db.store.exec(baseline)
  db.store.prepare('INSERT INTO studyloop_imports VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(14,user,data.exam.id,data.exam.title,data.subject.id,data.subject.name,data.chapter.id,data.chapter.name,data.section.id,data.section.name,now,payload)
  const before=db.store.prepare('SELECT * FROM studyloop_imports').get()
  db.store.exec(migration)
  const {source_session,source_url,...after}=db.store.prepare('SELECT * FROM studyloop_imports').get()
  assert.deepEqual(after,{...before})
  assert.equal(source_session,null);assert.equal(source_url,null)
  const item=ok(await saveSet(db))._meta.studyloop
  assert.equal(item.source.bound,false)
  assert.equal(item.sourceMatch,'unknown')
  assert.equal(count(db,'imports'),1)
  assert.ok(db.store.prepare("SELECT 1 FROM sqlite_schema WHERE name='studyloop_imports_scope_guard' AND type='trigger'").get())
  assert.deepEqual(db.store.prepare('PRAGMA foreign_key_check').all(),[])
  const other=changed(data,d=>d.exam.id='v3-new')
  assert.ok(ok(await saveSet(db,other)).structuredContent.sequence>14)
})
test('平台发现、原插件两个工具、应用可见性和资源隔离',async t=>{
  const db=fresh(t)
  const discovery=await rpc(db,'server/discover')
  assert.equal(discovery.resultType,'complete')
  assert.ok(discovery.capabilities.resources)
  const listing=await rpc(db,'tools/list')
  assert.equal(listing.cacheScope,'private')
  assert.deepEqual(listing.tools.slice(0,6).map(x=>x.name),['list_studyloop_catalog','import_question_set','open_studyloop','get_studyloop_submission','save_studyloop_grade','studyloop_workspace'])
  for(const name of ['list_studyloop_tasks','save_studyloop_task','search_studyloop_materials','read_studyloop_material'])assert.equal(listing.tools.filter(t=>t.name===name).length,1)
  const open=listing.tools[2]
  assert.deepEqual(open._meta['openai/ui'].entrypoints,[{type:'thread'}])
  assert.deepEqual(listing.tools.find(t=>t.name==='studyloop_workspace')._meta.ui.visibility,['app'])
  const uri=open._meta.ui.resourceUri
  assert.equal(listing.tools[1]._meta.ui.resourceUri,uri)
  ok(await saveSet(db))
  const page=(await rpc(db,'resources/read',{uri})).contents[0]
  assert.match(page.mimeType,/profile=mcp-app/)
  const launch=ok(await call(db,'open_studyloop',{examId:data.exam.id})).structuredContent
  assert.equal(launch.panelVersion,discovery.serverInfo.version)
  assert.equal(launch.sourceMatch,'current')
  assert.equal(uri,'ui://studyloop/practice-v'+launch.panelVersion.replaceAll('.','-')+'.html')
  for(const old of ['ui://studyloop/practice-v3.html','ui://studyloop/practice-v3-1.html','ui://studyloop/practice-v3-0-2.html']){
    const legacy=(await rpc(db,'resources/read',{uri:old})).contents[0]
    assert.equal(legacy.uri,old)
    assert.ok(legacy.text===page.text)
  }
  for(const fragment of [data.exam.id,user,session,accountFor(user)])assert.equal(page.text.includes(fragment),false)
  assert.deepEqual(page._meta.ui.csp,{connectDomains:[],resourceDomains:[]})
  assert.deepEqual(page._meta['openai/ui'].availableDisplayModes,['inline','fullscreen'])
  assert.equal((await rpc(db,'tools/list',{},user,session,false)).resultType,undefined)
  await assert.rejects(()=>rpc(db,'resources/read',{uri:'ui://unknown/page.html'}))
})
test('来源标识仅存摘要，拒绝公开链接和错误域名，重复导入不改变原会话',async t=>{
  const db=fresh(t)
  const importFrom=sourceChatUrl=>call(db,'import_question_set',{questionSet:data,sourceChatUrl})
  for(const x of ['https://chatgpt.com/share/abc123456','https://chatgpt.com.invalid/c/abcdefgh','http://chatgpt.com/c/abcdefgh','https://chatgpt.com/c/abcdefgh?other=1'])
    bad(await importFrom(x))
  assert.equal(count(db,'imports'),0)
  const sourceChatUrl='https://chatgpt.com/c/12345678-test'
  const item=ok(await importFrom(sourceChatUrl))
  assert.equal(item._meta.studyloop.source.url,sourceChatUrl)
  assert.equal(item._meta.studyloop.sourceMatch,'current')
  const row=db.store.prepare('SELECT source_session FROM studyloop_imports').get()
  assert.match(row.source_session,/^[a-f0-9]{64}$/)
  assert.equal(JSON.stringify(item).includes(row.source_session),false)
  assert.equal(JSON.stringify(item).includes(session),false)
  const dup=ok(await saveSet(db,data,'another-chat'))
  assert.equal(dup._meta.studyloop.sourceMatch,'other')
  assert.equal(dup._meta.studyloop.source.url,sourceChatUrl)
  assert.equal(count(db,'imports'),1)
  bad(await call(db,'open_studyloop',{examId:data.exam.id},'someone-else'))
})
test('聊天打开时为每份卷区分同会话、其他会话与面板缺失标识',async t=>{
  const {db,submit}=await sample(t)
  const other=changed(data,s=>s.exam.id='other-session-paper')
  ok(await saveSet(db,other,'separate-thread'))
  const source=ok(await call(db,'open_studyloop',{}))._meta.studyloop
  assert.deepEqual(source.recent.map(r=>[r.examId,r.sourceMatch]),[[data.exam.id,'current'],[other.exam.id,'other']])
  const panel=ok(await call(db,'open_studyloop',{examId:data.exam.id},user,null))._meta.studyloop
  assert.equal(panel.sourceMatch,'unknown')
  const receipt=ok(await workspace(db,submit,user,null))._meta.studyloop
  assert.equal(receipt.source.bound,true)
  assert.equal(receipt.sourceMatch,'unknown')
  bad(await read(db,ids,user,null),/来源/)
  ok(await read(db))
})
test('账户、来源站和原对话分别校验，失败不落库',async t=>{
  const {db,submit,grade}=await sample(t)
  const api=async(origin,account,owner=user)=>worker.fetch(new Request(url+'/api/studyloop/review',{method:'POST',
    headers:{'content-type':'application/json',origin,'x-studyloop-account':account,'oai-authenticated-user-id':owner},body:JSON.stringify(submit)}),db.env)
  assert.equal((await api('https://not-studyloop.local',accountFor(user))).status,403)
  assert.equal((await api(url,accountFor('other'))).status,403)
  assert.ok([401,403].includes((await api(url,accountFor(user),'')).status))
  bad(await call(db,'studyloop_workspace',{account:accountFor('other'),request:submit}),/账号/)
  bad(await workspace(db,submit,'other'))
  bad(await workspace(db,submit,''))
  assert.equal(count(db,'submissions'),0)
  const r=await api(url,accountFor(user))
  assert.equal(r.status,200);assert.equal((await r.json()).sourceMatch,'unknown')
  for(const thread of ['other-thread','',null]){
    bad(await read(db,ids,user,thread),/来源/)
    bad(await save(db,grade,user,thread),/来源/)
  }
  bad(await read(db,ids,'other'))
  bad(await save(db,grade,'other'))
  bad(await workspace(db,{action:'read',attemptId:ids.attemptId},'other'))
  assert.equal(count(db,'grades'),0)
  assert.equal(ok(await read(db)).structuredContent.attemptId,ids.attemptId)
  assert.equal(ok(await save(db,grade)).structuredContent.total,4)
})
test('已交卷快照和题目、小问、选项、图片 ID 要求一致，幂等重试不可改写',async t=>{
  const {db,submit}=await sample(t)
  for(const op of [
    a=>delete a.answers.q5,a=>delete a.answers.q4.parts.d,a=>a.answers.q4.parts.extra={text:'',images:[]},
    a=>a.answers.q1.selected=['B','B'],a=>a.answers.q1.selected=['Z'],a=>a.lastQuestionId='no-such-q',
    a=>a.submittedAt='2020-01-01T00:00:00.000Z',a=>a.examId='wrong',a=>a.snapshot.exam.title='不同卷',
    a=>a.snapshot.exam.questions[3].parts[0].points=70,a=>delete a.submittedAt,
    a=>a.answers.q4.parts.a.images.push({id:'missing',name:'img.png',rotation:0})
  ])bad(await workspace(db,changed(submit,x=>op(x.attempt))))
  assert.equal(count(db,'submissions'),0)
  for(let i=0;i<3;i++)assert.equal(ok(await workspace(db,submit))._meta.studyloop.gradingId,ids.gradingId)
  bad(await workspace(db,changed(submit,x=>x.attempt.answers.q4.parts.a.text='changed')))
  bad(await workspace(db,changed(submit,x=>x.gradingId='another')))
  bad(await workspace(db,changed(submit,x=>x.attempt.id='another')))
  assert.equal(count(db,'submissions'),1)
  bad(await read(db,{...ids,page:2}))
  const record=ok(await workspace(db,{action:'read',attemptId:ids.attemptId}))._meta.studyloop
  assert.deepEqual(record.attempt,submit.attempt)
})
test('批改拒绝错号、漏项、重复项、超分、未答给分与总分不一致，允许相同回执重放',async t=>{
  const {db,submit,grade}=await sample(t)
  bad(await save(db,grade))
  ok(await workspace(db,submit))
  for(const field of Object.keys(ids))bad(await read(db,{...ids,[field]:'wrong'}))
  for(const op of [
    ...['subjectId','examId','attemptId','gradingId'].map(field=>g=>g[field]='wrong'),
    g=>g.results.pop(),g=>g.results[4].questionId='q1',g=>g.results[1].questionId='extra',
    g=>g.results[3].parts.pop(),g=>g.results[3].parts[2].id='a',g=>g.results[3].parts[2].id='wrong',
    g=>g.results[3].score=3,g=>g.results[0].score=1,g=>g.results[3].parts[0].score=4.123,
    g=>{g.results[3].score=6;g.results[3].parts[0].score=6},
    g=>{g.results[3].score=6;g.results[3].parts[1].score=2},
  ])bad(await save(db,changed(grade,op)))
  assert.equal(count(db,'grades'),0)
  assert.equal(ok(await save(db,grade)).structuredContent.duplicate,false)
  assert.equal(ok(await save(db,grade)).structuredContent.duplicate,true)
  bad(await save(db,changed(grade,g=>g.advice='冲突版本')))
  const state=ok(await workspace(db,{action:'status',attemptId:ids.attemptId}))._meta.studyloop
  assert.equal(state.grade.results[3].score,4)
  assert.equal(count(db,'grades'),1)
  const feed=ok(await workspace(db,{action:'feed',submissions:0,grades:0}))._meta.studyloop
  assert.deepEqual(feed,{submissions:[{sequence:1,attemptId:ids.attemptId}],grades:[{sequence:1,attemptId:ids.attemptId}]})
  assert.deepEqual(ok(await workspace(db,{action:'feed',submissions:1,grades:1}))._meta.studyloop,{submissions:[],grades:[]})
})
test('无来源标识的旧试卷只按所属账号和明确 ID 取卷，图片只返回给对应答卷',async t=>{
  const {db,submit,grade}=await sample(t,null)
  const {attemptId}=ids
  const imageId='ink-part-c'
  const upload={action:'upload',attemptId,imageId,dataUrl:png}
  bad(await workspace(db,{...upload,dataUrl:'data:image/png;base64,ZmFrZQ=='}))
  bad(await workspace(db,{...upload,dataUrl:png.replace('image/png','image/jpeg')}))
  assert.equal(count(db,'answer_images'),0)
  for(let i=0;i<2;i++)ok(await workspace(db,upload))
  assert.equal(count(db,'answer_images'),1)
  const img={id:imageId,name:'work.png',rotation:90}
  submit.attempt.answers.q4.parts.c.images=[img]
  bad(await workspace(db,changed(submit,s=>s.attempt.answers.q4.parts.b.images=[img])))
  const receipt=ok(await workspace(db,submit))._meta.studyloop
  assert.equal(receipt.source.bound,false);assert.equal(receipt.sourceMatch,'unknown')
  bad(await workspace(db,{...upload,imageId:'new'}))
  bad(await workspace(db,{action:'image',attemptId,imageId},'other'))
  bad(await workspace(db,{action:'image',attemptId,imageId:'other'}))
  const answer=ok(await read(db,ids,user,null))
  assert.match(answer.content[1].text,/q4 小问 c.*90°/)
  assert.equal(answer.content[2].data,png.split(',')[1])
  assert.equal(answer.content[2].mimeType,'image/png')
  assert.equal(ok(await save(db,grade,user,null)).structuredContent.total,4)
})
test('长中文和补充平面字符分页无截断',async t=>{
  const {db,submit}=await sample(t)
  const text='图论🙂通路📖例子。'.repeat(4600)
  submit.attempt.answers.q4.parts.b.text=text
  ok(await workspace(db,submit))
  let page=1, merged=''
  while(page){
    const item=ok(await read(db,{...ids,page}))
    const fragment=item.content[0].text.split('\n').slice(2).join('\n')
    assert.doesNotMatch(fragment,/^[\udc00-\udfff]|[\ud800-\udbff]$/)
    merged+=fragment
    page=item.structuredContent.nextPage
  }
  assert.equal(JSON.parse(merged.split('\n')[3]).answer.parts.b.text,text)
})
