import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {database,worker,call,rpc,saveSet,user,accountFor,url,session,data} from './v3-fixture.mjs'

const start='start_studyloop_lesson',finish='finish_studyloop_lesson'
const scope={subjectId:data.subject.id,chapterId:data.chapter.id,sectionId:data.section.id}
const names={subject:data.subject.name,chapter:data.chapter.name,section:data.section.name}
const query={mode:'lesson',...names,topic:'握手定理'}
const draft={mnemonic:'每条边，两个端点',explanation:'无向图的每条边贡献两个端点，总度数等于边数的两倍。',
  example:'三角形三条边，顶点度数和是 6。',source:'合成新课 · 按端点计数'}
const grant=(permission,expected='off')=>({subjectId:scope.subjectId,permission,expected})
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

async function setup(t,level='direct'){
  const db=database()
  t.after(db.close)
  if(level!=='off')await api(db,'permission',grant(level))
  return db
}
const ask=async(db,q=query)=>good(await call(db,start,q))
const send=async(db,input)=>good(await call(db,finish,input))
const lessonOf=async(db,q=query)=>{
  const value=await ask(db,q)
  assert.equal(value.status,'ready',JSON.stringify(value))
  return {lesson:value.lesson,confirmed:true,...(value.needsDraft?{draft}:{})}
}
const stats=db=>['versions','learning'].map(k=>db.store.prepare('SELECT COUNT(*) AS n FROM studyloop_atlas_'+k).get().n)
const accept=(db,id,skipLearning=false)=>api(db,'confirm',{id,expectedVersion:1,expectedLearningRevision:1,skipLearning})
const history=(db,id)=>api(db,'learning',{id})
const review={mode:'review',topic:query.topic}

test('现代与旧 MCP 可发现聊天入口，检查码按天一致，未登录拒绝且全程零目录与学情查询',async()=>{
  const db={env:{DB:{prepare(){assert.fail('检查不得查询数据库')},batch(){assert.fail('检查不得写入')}}}}
  for(const modern of [true,false]){
    const {tools}=await rpc(db,'tools/list',{},user,session,modern)
    const a=tools.find(t=>t.name===start),b=tools.find(t=>t.name===finish)
    assert.equal(a.annotations.readOnlyHint,true)
    assert.equal(b.annotations.readOnlyHint,false)
    assert.equal(b.annotations.idempotentHint,true)
    assert.deepEqual(a.inputSchema.required,['mode'])
    assert.deepEqual(b.inputSchema.required,['lesson','confirmed'])
    assert.match(a.description,/finish_studyloop_lesson/)
    const check=good(await rpc(db,'tools/call',{name:start,arguments:{mode:'check'}},user,session,modern))
    const stamp=createHash('sha256').update('StudyLoop-chat-v31/check/'+new Date().toISOString().slice(0,10)).digest('hex')
    assert.equal(check.checkCode,'SL31-'+stamp.slice(0,6).toUpperCase())
    assert.equal(check.feature,'StudyLoop-chat-v31')
    assert.equal(check.url,url+'/#atlas')
    assert.equal(check.readStudyData,false)
    assert.equal(check.write,false)
    assert.deepEqual(check.tools,[start,finish])
    assert.equal(JSON.stringify(check).includes(user),false)
  }
  assert.match((await rpc(db,'initialize',{},user,session,false)).instructions,/学完/)
  bad(await call(db,start,{mode:'check'},''))
  bad(await call(db,finish,{confirmed:true},''))
  assert.equal((await ask(db,{mode:'lesson'})).status,'askTopic')
})

test('既有四档授权均不升级，只有本人在原站设置 direct 后可用，保留手动同步兼容读法',async t=>{
  const db=await setup(t,'off')
  const subject={subjectId:scope.subjectId}
  let previous='off'
  for(const level of ['off','read','propose','sync']){
    if(level!=='off')await api(db,'permission',grant(level,previous))
    const answer=await ask(db)
    assert.equal(answer.status,'setup')
    assert.equal(answer.names,undefined)
    assert.equal((await api(db,'chatInfo',subject)).permission,level)
    previous=level
  }
  const change=grant('direct','sync')
  assert.equal((await web(db,'permission',change,user,'https://elsewhere.invalid')).status,403)
  assert.equal((await web(db,'permission',change,user,url,accountFor('other'))).status,403)
  await api(db,'permission',change)
  assert.equal((await web(db,'permission',change)).status,409)
  assert.equal((await api(db,'chatInfo',subject)).permission,'direct')
  assert.equal((await api(db,'learningInfo',subject)).permission,'sync')
  assert.equal((await api(db,'info',subject)).permission,'propose')
  assert.equal(good(await call(db,start,query,'other')).status,'setup')
  assert.equal((await ask(db,{...query,subject:'另一个未授权科目'})).status,'unavailable')
  const request=await lessonOf(db)
  await api(db,'permission',grant('sync','direct'))
  bad(await call(db,finish,request))
  assert.deepEqual(stats(db),[0,0])
})

test('普通名称定位、只给章节时分步选知识点，保留分页和目录，重名不盲选，不制造试卷',async t=>{
  const db=await setup(t)
  // Seed this test with intentionally synthetic connected directories rather than
  // assuming the deployed workspace already contains specific courses.
  for(let i=0;i<10;i++){
    await api(db,'connect',{subject:data.subject,chapter:{...data.chapter,subjectId:data.subject.id},
      section:{id:i===0?data.section.id:i===1?'graphs-101':'fixtures-'+i,chapterId:data.chapter.id,name:i===0?data.section.name:i===1?'10.1 图的概念':'合成小节 '+i}})
  }
  const options=await ask(db,{mode:'lesson',topic:query.topic})
  assert.equal(options.status,'choose')
  assert.equal(options.choices.length,8)
  const next=await ask(db,{mode:'lesson',topic:query.topic,offset:options.nextOffset})
  assert.ok(next.choices.length&&next.choices.every(p=>!options.choices.some(o=>o.sectionId===p.sectionId)))
  assert.equal((await ask(db,{mode:'lesson',subject:data.subject.name})).status,'choose')
  const section=await ask(db,{mode:'lesson',section:'１０.２   图的术语'})
  assert.equal(section.status,'section')
  assert.deepEqual(section.topics,[])
  for(const id of [scope.sectionId,'graphs-101']){
    const lesson=await lessonOf(db,{mode:'lesson',topic:query.topic,section:id})
    assert.equal(lesson.lesson.sectionId,id)
    await accept(db,(await send(db,lesson)).id)
  }
  const result=await ask(db,review)
  assert.equal(result.status,'choose')
  assert.equal(result.choices.length,2)
  assert.ok(result.choices.every(o=>o.id&&o.names.length===3))
  for(const pick of result.choices){
    const one=await ask(db,{...review,id:pick.id,section:pick.sectionId})
    assert.equal(one.lesson.id,pick.id)
    assert.equal(one.needsDraft,false)
  }
  assert.equal((await ask(db,{mode:'review',section:names.section})).topics[0].title,query.topic)
  bad(await call(db,start,{...review,section:'graphs-101',id:result.choices.find(c=>c.sectionId===scope.sectionId).id}))
  assert.equal(db.store.prepare('SELECT COUNT(*) n FROM studyloop_imports').get().n,0)
})

test('新课随稿核实，回访仅凭标题复习，内容不覆盖，原请求重试幂等，版本冲突和自评隔离',async t=>{
  const db=await setup(t)
  good(await saveSet(db))
  const original=db.store.prepare('SELECT * FROM studyloop_imports').all()
  const input=await lessonOf(db)
  assert.equal(input.lesson.version,0)
  assert.equal(input.lesson.revision,0)
  assert.deepEqual(stats(db),[0,0])
  const first=await send(db,input)
  const id=first.id
  assert.equal(first.status,'pending')
  assert.equal(first.duplicate,false)
  assert.equal(first.url,url+'/#atlas/'+[scope.subjectId,scope.chapterId,scope.sectionId,id].join('/'))
  assert.equal((await send(db,input)).duplicate,true)
  const pending=await ask(db)
  assert.equal(pending.status,'pending')
  assert.equal(pending.lesson,undefined)
  assert.ok(!JSON.stringify(pending).includes(draft.mnemonic))
  assert.equal((await history(db,id)).current,null)
  assert.equal((await history(db,id)).staged.activity.kind,'lesson')
  bad(await call(db,finish,{...input,draft:{...draft,example:'替换'}}))
  bad(await call(db,finish,{...input,reviewOn:'2027-01-03'}))
  assert.deepEqual(stats(db),[1,1])
  await accept(db,id)
  assert.equal((await send(db,input)).status,'recorded')
  const before=await api(db,'get',{id})
  const result=await ask(db,review)
  assert.equal(result.status,'ready')
  assert.equal(result.lesson.version,2)
  assert.equal(result.lesson.revision,1)
  assert.equal(result.lesson.id,id)
  assert.equal(result.current.rating,null)
  assert.equal(result.current.reviewOn,null)
  assert.equal(result.needsDraft,false)
  const stale=await lessonOf(db,review)
  const body={lesson:result.lesson,confirmed:true,selfAssessment:{value:'needsReview',basis:'合成自评依据，仅本人可见'},reviewOn:'2027-01-02'}
  bad(await call(db,finish,{...body,draft}))
  const second=await send(db,body)
  assert.equal(second.duplicate,false)
  assert.equal(second.status,'recorded')
  bad(await call(db,finish,stale))
  assert.equal((await send(db,body)).duplicate,true)
  assert.equal((await send(db,input)).status,'superseded')
  const after=await ask(db,review)
  assert.equal(after.current.rating,'needsReview')
  assert.equal(after.current.reviewOn,'2027-01-02')
  assert.ok(!JSON.stringify(after).includes('合成自评依据'))
  assert.ok(!JSON.stringify(after).includes(session))
  assert.deepEqual(await api(db,'get',{id}),before)
  assert.deepEqual(stats(db),[2,2])
  assert.deepEqual(db.store.prepare('SELECT * FROM studyloop_imports').all(),original)
  const record=await history(db,id)
  assert.equal(record.current.activity.kind,'review')
  assert.equal(record.history.length,2)
  assert.equal(record.current.bound,true)
})

test('仅开始、取消、未提供确认证据字段、模板参数错、跨账号、串聊天和改写位置均不落库',async t=>{
  const db=await setup(t)
  const request=await lessonOf(db)
  const {lesson}=request
  for(const extra of [{confirmed:false},{confirmed:undefined},{draft:undefined},{draft:{...draft,source:''}},
    {draft:{...draft,links:[{targetId:'missing',type:'prerequisite',source:'无此点',inferred:true}]}},
    {draft:{...draft,references:[{id:'missing',title:'不存在的资料',format:'PDF',position:1}]}},
    {reviewOn:'2025-02-30'},{selfAssessment:{value:'mastered'}},{operationId:'spoof'},
    ...[{id:'x'},{title:'变更名称'},{mode:'review'},{sectionId:'graphs-101'},{version:1},{revision:1},
      {runId:crypto.randomUUID()},{binding:'a'.repeat(32)}].map(part=>({lesson:{...lesson,...part}}))]){
    bad(await call(db,finish,{...request,...extra}))
  }
  bad(await call(db,finish,request,'another'))
  bad(await call(db,finish,request,user,'another-chat'))
  bad(await call(db,finish,request,user,null))
  assert.deepEqual(stats(db),[0,0])
  const unbound=good(await call(db,start,query,user,null)).lesson
  const input={...request,lesson:unbound}
  bad(await call(db,finish,input))
  const pending=good(await call(db,finish,input,user,null))
  assert.equal((await history(db,pending.id)).staged.bound,false)
  await accept(db,pending.id,true)
  assert.equal(good(await call(db,finish,input,user,null)).status,'dismissed')
  assert.equal((await history(db,pending.id)).current,null)
})

test('同时重复完成、同题冲突、提交瞬间撤权和第二条 SQL 失败均不产生半条新课',async t=>{
  const db=await setup(t)
  const request=await lessonOf(db)
  const collision=await lessonOf(db)
  const batch=db.env.DB.batch
  db.env.DB.batch=async list=>{
    db.store.exec('UPDATE studyloop_atlas_access SET learning_sync=1')
    return batch(list)
  }
  bad(await call(db,finish,request))
  assert.deepEqual(stats(db),[0,0])
  db.env.DB.batch=batch
  await api(db,'permission',grant('direct','sync'))
  db.store.exec("CREATE TRIGGER abort_event BEFORE INSERT ON studyloop_atlas_learning BEGIN SELECT RAISE(ABORT,'forced'); END")
  bad(await call(db,finish,request))
  assert.deepEqual(stats(db),[0,0])
  db.store.exec('DROP TRIGGER abort_event')
  const saved=await Promise.all([send(db,request),send(db,request)])
  assert.deepEqual(saved.map(s=>s.duplicate).sort(),[false,true])
  bad(await call(db,finish,collision))
  assert.deepEqual(stats(db),[1,1])
  const id=saved[0].id
  await accept(db,id)
  const again=await lessonOf(db,review)
  const result=await Promise.all([send(db,again),send(db,again)])
  assert.deepEqual(result.map(s=>s.duplicate).sort(),[false,true])
  assert.deepEqual(stats(db),[2,2])
  const fresh=await lessonOf(db,review)
  const prepare=db.env.DB.prepare
  db.env.DB.prepare=sql=>{
    if(sql.includes('INSERT INTO studyloop_atlas_learning'))db.store.exec('UPDATE studyloop_atlas_access SET learning_sync=1')
    return prepare(sql)
  }
  bad(await call(db,finish,fresh))
  bad(await call(db,finish,again))
  assert.deepEqual(stats(db),[2,2])
  assert.equal(db.store.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
})

test('保留先修证据与推断标记，明确退回后旧回执不再生效',async t=>{
  const db=await setup(t)
  const first=await send(db,await lessonOf(db))
  await accept(db,first.id)
  const second=await lessonOf(db,{...query,topic:'奇度顶点的个数'})
  second.draft={mnemonic:'奇度成对',explanation:'总度数是偶数，奇度顶点只能有偶数个。',source:'合成课 · 奇度',
    links:[{type:'prerequisite',targetId:first.id,source:'合成课用握手定理推导',inferred:true}]}
  const saved=await send(db,second)
  assert.deepEqual((await api(db,'get',{id:saved.id})).links,second.draft.links)
  await api(db,'dismiss',{id:saved.id,expectedVersion:1})
  assert.equal((await send(db,second)).status,'dismissed')
  assert.equal((await history(db,saved.id)).current,null)
  assert.equal((await ask(db,{...query,topic:second.lesson.title})).status,'ready')
})
