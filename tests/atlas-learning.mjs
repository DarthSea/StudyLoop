import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {database,worker,call,rpc,saveSet,user,accountFor,url,session,data,baseline,migration,changes} from './v3-fixture.mjs'
import {materialEnv,pack} from './material-env.mjs'
import {upgradePreview} from '../preview/atlas/upgrade.mjs'

const lookup='locate_studyloop_concept',sync='sync_studyloop_learning',propose='propose_studyloop_concept',list='list_studyloop_concepts'
const scope={subjectId:data.subject.id,chapterId:data.chapter.id,sectionId:data.section.id}
const names={subject:data.subject.name,chapter:data.chapter.name,section:data.section.name}
const point={...scope,id:'handshake',title:'握手定理',mnemonic:'一条边，两个端点',explanation:'按端点计数。',example:'三角形总度数为 6。',links:[],source:'合成讲义第 2 页'}
const grant=(permission,expected='off')=>({subjectId:scope.subjectId,permission,expected})
const proposal={point,expectedVersion:0,operationId:'draft-1'}
const lesson={...scope,id:point.id,version:1,expectedRevision:0,confirmed:true,operationId:'event-1',proposalOperationId:'draft-1',
  activity:{kind:'lesson',source:'合成课堂，学生要求同步',note:'专用测试笔记，不向 Agent 返回',reviewOn:'2027-01-02'}}
const review={...scope,id:point.id,version:2,expectedRevision:1,confirmed:true,operationId:'event-2',
  activity:{kind:'review',source:'合成复习',selfAssessment:{value:'needsReview',basis:'学生自述仍需梳理端点计数。'}}}
const good=r=>{assert.equal(r.isError,false,r.content?.[0]?.text?.slice(0,230));return r.structuredContent}
const bad=r=>assert.equal(r.isError,true)
function web(db,action,data,owner=user,origin=url,account=accountFor(owner)){
  return worker.fetch(new Request(url+'/api/studyloop/atlas',{method:'POST',
    headers:{'content-type':'application/json',origin,'X-StudyLoop-Account':account,'oai-authenticated-user-id':owner},
    body:JSON.stringify({action,data})}),db.env)
}
async function api(db,action,data){
  const r=await web(db,action,data)
  const value=await r.json()
  assert.ok(r.ok,JSON.stringify(value).slice(0,240))
  return value
}
const get=(db,id=point.id)=>api(db,'learning',{id})
const confirm=async(db,expectedVersion=1,id=point.id)=>api(db,'confirm',{id,expectedVersion,expectedLearningRevision:(await get(db,id)).revision})
const find=(db,q={})=>call(db,lookup,{...names,title:point.title,...q})
const record=(db,v,patch={})=>call(db,sync,{...v,...patch})
const fresh=t=>{const db=database();t.after(db.close);return db}
async function staged(t){
  const db=fresh(t)
  await api(db,'permission',grant('sync'))
  good(await call(db,propose,proposal))
  good(await record(db,lesson))
  return db
}

test('不能在旧页面误收后来到达的自评，可单独接受正文，失效记录不顶替已生效记录',async t=>{
  const db=await staged(t)
  const change={id:point.id,expectedVersion:1}
  for(const extra of [{},{expectedLearningRevision:0},{expectedLearningRevision:2}]){
    assert.equal((await web(db,'confirm',{...change,...extra})).status,409)
  }
  await api(db,'confirm',{...change,expectedLearningRevision:1,skipLearning:true})
  assert.equal((await get(db)).current,null)
  assert.equal(good(await record(db,lesson)).status,'dismissed')
  assert.equal(good(await call(db,propose,proposal)).confirmedVersion,2)
  good(await record(db,review))
  bad(await call(db,propose,{...proposal,expectedVersion:2,operationId:'unchanged'}))
  const next={point:{...point,title:'握手定理修订'},operationId:'edit2',expectedVersion:2}
  good(await call(db,propose,next))
  good(await record(db,lesson,{version:3,expectedRevision:2,proposalOperationId:'edit2',operationId:'ev3'}))
  assert.equal(good(await record(db,review)).status,'recorded')
  await confirm(db,3)
  assert.equal(good(await call(db,propose,proposal)).status,'superseded')
  assert.equal(good(await record(db,review)).status,'superseded')
})

test('V29 权限升级不默认读写自评，原版本、题库、来源与记录隔离',async t=>{
  const tail=await readFile('drizzle/0008_studyloop_atlas_learning.sql','utf8')
  const db=database(':memory:',false);t.after(db.close)
  const idx=changes.indexOf(tail)
  assert.ok(idx>0)
  db.store.exec(baseline+'\n'+migration+'\n'+changes.slice(0,idx))
  good(await saveSet(db))
  db.store.prepare("INSERT INTO studyloop_atlas_access VALUES(?,?,'propose')").run(user,scope.subjectId)
  db.store.prepare("INSERT INTO studyloop_atlas_versions VALUES(?,?,?,?,?,2,'confirmed','user',NULL,?,?)")
    .run(user,point.id,scope.subjectId,scope.chapterId,scope.sectionId,new Date().toISOString(),JSON.stringify(point))
  const old=db.store.prepare('SELECT * FROM studyloop_imports').all()
  db.store.exec(tail)
  const result=good(await find(db))
  assert.equal(result.canSync,false)
  assert.equal(result.learning,undefined)
  assert.equal(result.matches[0].version,2)
  bad(await record(db,review,{expectedRevision:0}))
  bad(await call(db,propose,{...proposal,point:{...point,id:'copy',title:'  握手定理 '}}))
  assert.deepEqual(old,db.store.prepare('SELECT * FROM studyloop_imports').all())
  assert.equal((await get(db)).revision,0)
  assert.equal((await web(db,'permission',grant('sync','propose'),user,'https://other.invalid')).status,403)
  assert.equal((await web(db,'permission',grant('sync','propose'),user,url,accountFor('other'))).status,403)
  assert.equal((await web(db,'record',review,'')).status,401)
  assert.equal(db.store.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
})

test('独立预览旧 SQLite 升级可重复且保留试卷，新版避免重新播种',async t=>{
  const db=database(':memory:',false);t.after(db.close)
  const tail=await readFile('drizzle/0008_studyloop_atlas_learning.sql','utf8')
  db.store.exec(baseline+'\n'+migration+'\n'+changes.slice(0,changes.indexOf(tail))+'\nPRAGMA user_version=1')
  good(await saveSet(db))
  const before=db.store.prepare('SELECT * FROM studyloop_imports').all()
  await upgradePreview(db.store)
  await upgradePreview(db.store)
  assert.equal(db.store.prepare('PRAGMA user_version').get().user_version,2)
  assert.deepEqual(before,db.store.prepare('SELECT * FROM studyloop_imports').all())
  await api(db,'permission',grant('sync'))
  assert.equal(good(await find(db)).canSync,true)
})

test('真实层级按名称或 ID 精确查询，新课与复习分开，MCP 不泄露自评依据、笔记或来源会话',async t=>{
  const db=fresh(t)
  for(const modern of [false,true]){
    const tools=(await rpc(db,'tools/list',{},user,null,modern)).tools
    assert.equal(tools.find(x=>x.name===lookup).annotations.readOnlyHint,true)
    assert.equal(tools.find(x=>x.name===sync).annotations.readOnlyHint,false)
  }
  bad(await find(db))
  await api(db,'permission',grant('sync'))
  bad(await find(db,{chapter:'错误章节'}))
  bad(await call(db,lookup,names))
  const none=good(await find(db))
  assert.equal(none.match,'none')
  bad(await find(db,{id:'wrong-id'}))
  assert.equal(none.canSync,true)
  assert.equal(none.canPropose,true)
  const draft=good(await call(db,propose,proposal))
  assert.equal(draft.status,'draft')
  assert.equal(good(await call(db,propose,proposal)).duplicate,true)
  bad(await call(db,propose,{...proposal,point:{...point,explanation:'更改内容'}}))
  bad(await call(db,propose,proposal,user,'another-session'))
  bad(await call(db,propose,{...proposal,point:{...point,id:'duplicate'},operationId:'duplicate'}))
  bad(await record(db,lesson,{confirmed:false}))
  bad(await record(db,lesson,{proposalOperationId:'wrong'}))
  bad(await call(db,sync,lesson,user,'other-session'))
  bad(await record(db,lesson,{sectionId:'wrong-section'}))
  bad(await record(db,lesson,{activity:{...lesson.activity,selfAssessment:{value:'mastered'}}}))
  bad(await record(db,lesson,{activity:{...lesson.activity,reviewOn:'2026-02-31'}}))
  bad(await call(db,sync,lesson,'other'))
  assert.equal(good(await record(db,lesson)).status,'pending')
  assert.equal(good(await record(db,lesson)).duplicate,true)
  assert.equal((await get(db)).current,null)
  assert.equal((await get(db)).staged.activity.kind,'lesson')
  assert.deepEqual(good(await call(db,list,{subjectId:scope.subjectId})).points,[])
  assert.equal(good(await find(db)).match,'none')
  await confirm(db)
  assert.equal(good(await record(db,lesson)).status,'recorded')
  const saved=await get(db)
  assert.equal(saved.current.activity.kind,'lesson')
  assert.equal(saved.current.activity.selfAssessment,undefined)
  assert.equal(saved.staged,null)
  assert.equal(saved.history.length,1)
  assert.equal(good(await call(db,propose,proposal)).status,'confirmed')
  const located=good(await find(db,{chapter:scope.chapterId,section:scope.sectionId}))
  assert.equal(located.learning.revision,1)
  assert.ok(located.path.endsWith('/'+point.id))
  assert.equal(located.learning.current.rating,null)
  bad(await record(db,review,{version:1}))
  bad(await record(db,review,{expectedRevision:0}))
  assert.equal(good(await record(db,review)).status,'recorded')
  assert.equal(good(await record(db,review)).duplicate,true)
  bad(await record(db,review,{activity:{...review.activity,source:'changed'}}))
  assert.equal(good(await record(db,lesson)).status,'superseded')
  const response=good(await find(db))
  assert.equal(response.learning.current.rating,'needsReview')
  assert.ok(!/学生自述|测试笔记|v3-math-test|session|operationId/.test(JSON.stringify(response)))
  assert.equal((await api(db,'history',{id:point.id})).revisions.length,2)
  assert.equal((await get(db)).history.length,2)
  assert.equal((await web(db,'learning',{id:point.id},'other')).status,200)
  assert.equal((await (await web(db,'learning',{id:point.id},'other')).json()).current,null)
  await api(db,'permission',grant('read','sync'))
  assert.equal(good(await find(db)).learning,undefined)
  bad(await record(db,review))
  await api(db,'permission',grant('off','read'))
  bad(await find(db))
  bad(await call(db,propose,proposal))
  assert.equal((await get(db)).history.length,2)
})

test('并发和超时重放只写一次，手工更正与撤回保留审计，分页与持久化',async t=>{
  await mkdir('.test-results',{recursive:true})
  const file=join(await mkdtemp('.test-results/learning-'),'scope.sqlite')
  let db=database(file);t.after(()=>db.close())
  await api(db,'permission',grant('sync'))
  const drafts=await Promise.all([1,2].map(()=>call(db,propose,proposal)))
  assert.deepEqual(drafts.map(d=>good(d).duplicate).sort(),[false,true])
  good(await record(db,lesson))
  await confirm(db)
  const race=await Promise.all([1,2].map(()=>record(db,review)))
  assert.deepEqual(race.map(r=>good(r).duplicate).sort(),[false,true])
  const conflict=await Promise.all([1,2].map(i=>record(db,review,{operationId:'try'+i,expectedRevision:2})))
  assert.equal(conflict.filter(r=>!r.isError).length,1)
  const edited={...review,operationId:'fix',expectedRevision:3,activity:{kind:'correction',source:'手工更正',reviewOn:'2027-01-07'}}
  assert.equal((await api(db,'record',edited)).revision,4)
  const clear={...edited,operationId:'remove',expectedRevision:4,activity:{kind:'clear',source:'误记'}}
  assert.equal((await api(db,'record',clear)).status,'recorded')
  assert.equal((await get(db)).current.activity.kind,'clear')
  assert.equal((await web(db,'record',{...clear,operationId:'again',expectedRevision:5})).status,409)
  for(let i=5;i<11;i++)good(await record(db,review,{operationId:'n'+i,expectedRevision:i}))
  db.close();db=database(file,false)
  const page=await get(db)
  assert.equal(page.next,4)
  assert.deepEqual((await api(db,'learning',{id:point.id,before:page.next})).history.map(s=>s.revision),[3,2,1])
  assert.equal(page.history.find(e=>e.revision===4).author,'user')
  assert.equal(page.current.revision,11)
  assert.equal((await api(db,'get',{id:point.id})).version,2)
})

test('原草稿被退回或改写时预留记录不生效，禁止错归属或越权续写',async t=>{
  const db=await staged(t)
  assert.equal((await api(db,'save',{point:{...point,title:'用户订正'},expectedVersion:1})).head,2)
  await confirm(db,2)
  assert.equal((await get(db)).current,null)
  assert.equal(good(await record(db,lesson)).status,'dismissed')
  assert.equal(good(await call(db,propose,proposal)).status,'superseded')
  const next={point,expectedVersion:3,operationId:'reword'}
  good(await call(db,propose,next))
  const log={...lesson,version:4,operationId:'latest',proposalOperationId:'reword',expectedRevision:1}
  good(await record(db,log))
  bad(await record(db,log,{operationId:'overwrite',expectedRevision:2}))
  await api(db,'dismiss',{id:point.id,expectedVersion:4})
  assert.equal((await get(db)).current,null)
  assert.equal(good(await record(db,log)).status,'dismissed')
  assert.equal(good(await record(db,review,{version:3,expectedRevision:2})).revision,3)
  assert.equal((await get(db)).history.length,1)
  assert.equal((await web(db,'permission',grant('off','propose'))).status,409)
})

test('仅连接本人选定的小节，不创建试卷，不接受重名歧义或目录冲突',async t=>{
  const db=fresh(t)
  const dir={subject:{id:'own',name:'学习笔记'},chapter:{id:'math',name:'第一章',subjectId:'own'},
    section:{id:'calculus',name:'积分',chapterId:'math'}}
  const q={subject:'学习笔记',chapter:'第一章',section:'积分',title:'分部积分'}
  assert.equal((await api(db,'connect',dir)).connected,true)
  assert.equal((await api(db,'connect',dir)).sectionId,'calculus')
  bad(await call(db,lookup,q))
  assert.equal((await api(db,'directories',{})).items.length,1)
  assert.deepEqual((await (await web(db,'directories',{},'stranger')).json()).items,[])
  assert.equal((await web(db,'connect',{...dir,chapter:{...dir.chapter,name:'错误名称'}})).status,409)
  assert.equal(db.store.prepare('SELECT COUNT(*) AS n FROM studyloop_imports').get().n,0)
  await api(db,'permission',{subjectId:'own',permission:'sync',expected:'off'})
  const found=good(await call(db,lookup,q))
  assert.equal(found.sectionId,'calculus')
  good(await call(db,propose,{...proposal,point:{...point,title:q.title,subjectId:'own',chapterId:'math',sectionId:'calculus'}}))
  const incoming={...data,subject:dir.subject,chapter:{id:'math',name:'冲突'},section:{id:'calculus',name:'积分'}}
  bad(await saveSet(db,incoming))
  good(await saveSet(db,{...incoming,chapter:{id:'math',name:'第一章'}}))
  await api(db,'connect',{...dir,section:{...dir.section,id:'two'}})
  bad(await call(db,lookup,q))
  assert.equal(good(await call(db,lookup,{...q,section:'calculus'})).sectionId,'calculus')
})

test('课件页段核对所有者、标题、格式和位置，守住既有知识版本与明确先修方向',async t=>{
  const db=materialEnv();t.after(db.close)
  const file=await (await db.request('upload',pack(Buffer.from('%PDF-1.4\n%test\n%%EOF'),
    {title:'测试课件',subject:'离散数学',chapter:'图的术语',year:'2026',kind:'讲义',format:'PDF',filename:'lecture.pdf',mime:'application/pdf'},['第一页','第二页']))).json()
  const ref={id:file.file.id,title:'测试课件',position:2,format:'PDF'}
  await api(db,'permission',grant('sync'))
  for(const badRef of [{position:3},{title:'错名'},{format:'Word'},{id:crypto.randomUUID()}]){
    bad(await call(db,propose,{...proposal,point:{...point,references:[{...ref,...badRef}]}}))
  }
  const cited={...point,references:[ref]}
  good(await call(db,propose,{...proposal,point:cited}))
  assert.equal(good(await call(db,propose,{...proposal,point:cited})).duplicate,true)
  bad(await call(db,propose,proposal))
  await confirm(db)
  const legacy=db.store.prepare('SELECT payload,reference_data FROM studyloop_atlas_versions WHERE point_id=? AND version=2').get(point.id)
  assert.deepEqual(JSON.parse(legacy.payload),point)
  assert.deepEqual(JSON.parse(legacy.reference_data),[ref])
  const link={targetId:point.id,type:'prerequisite',inferred:true,source:'本课推导依赖端点计数'}
  good(await call(db,propose,{point:{...point,title:'奇度顶点定理',id:'odd',links:[link]},expectedVersion:0,operationId:'another'}))
  await confirm(db,1,'odd')
  const [first,second]=good(await call(db,list,{subjectId:scope.subjectId})).points
  assert.deepEqual(first.references,[ref])
  assert.deepEqual(second.links,[link])
  good(await call(db,propose,{point:{...cited,mnemonic:'修订口诀'},expectedVersion:2,operationId:'edit'}))
  assert.equal(good(await call(db,list,{subjectId:scope.subjectId,id:point.id})).points[0].mnemonic,point.mnemonic)
  await confirm(db,3)
  assert.deepEqual((await api(db,'history',{id:point.id})).revisions.map(r=>r.version),[4,3,2,1])
})

test('并行收录不能制造先修环，同节不自动建立关系，关联不受方向约束',async t=>{
  const db=fresh(t)
  await api(db,'permission',grant('sync'))
  const p=(id,targets=[],type='prerequisite')=>({...point,id,title:id,links:targets.map(targetId=>({
    targetId,type,source:'合成教材',inferred:false,
  }))})
  const save=(point,expectedVersion=0)=>api(db,'save',{point,expectedVersion})
  for(const id of ['a','b','c']){await save(p(id));await confirm(db,1,id)}
  await save(p('b',['a']),2)
  await confirm(db,3,'b')
  await save(p('a',['c']),2)
  await save(p('c',['b']),2)
  const race=await Promise.all(['a','c'].map(id=>web(db,'confirm',{id,expectedVersion:3})))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  const i=race.findIndex(r=>r.status===409)
  assert.match((await race[i].json()).error,/循环/)
  const id=i?'c':'a',target=i?'b':'c'
  await save(p(id,[target],'related'),3)
  await confirm(db,4,id)
  assert.equal((await api(db,'get',{id})).links[0].type,'related')
})

test('教学 Skill 的四段合成参数实际通过定位、随稿确认和复习，重发只记一次',async t=>{
  const db=fresh(t)
  const md=await readFile('skills/studyloop-tutor/references/atlas.md','utf8')
  const [q,draft,course,revision]=[...md.matchAll(/```json\s*([^\x60]+)```/g)].map(m=>JSON.parse(m[1]))
  const {subjectId,chapterId,sectionId,id}=draft.point
  await api(db,'connect',{subject:{id:subjectId,name:q.subject},
    chapter:{id:chapterId,subjectId,name:q.chapter},section:{id:sectionId,chapterId,name:q.section}})
  await api(db,'permission',{subjectId,permission:'sync',expected:'off'})
  const first=good(await call(db,lookup,q))
  assert.equal(first.match,'none')
  assert.equal(first.canSync,true)
  assert.equal(good(await call(db,propose,draft)).status,'draft')
  assert.equal(good(await record(db,course)).status,'pending')
  await confirm(db,1,id)
  const checked=good(await call(db,lookup,q))
  assert.equal(checked.learning.revision,revision.expectedRevision)
  assert.equal(checked.matches[0].version,revision.version)
  assert.equal(good(await record(db,revision)).status,'recorded')
  assert.equal(good(await record(db,revision)).duplicate,true)
  const final=good(await call(db,lookup,q))
  assert.equal(final.learning.revision,2)
  assert.equal(final.learning.current.rating,'needsReview')
})
