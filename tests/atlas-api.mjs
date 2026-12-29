import {test} from 'node:test'
import assert from 'node:assert/strict'
import {accountFor,call,database,worker,user,rpc,url,baseline,migration,changes} from './v3-fixture.mjs'
import {readFile} from 'node:fs/promises'
const list='list_studyloop_concepts',propose='propose_studyloop_concept'
const scope={subjectId:'discrete-math',chapterId:'graphs-10',sectionId:'graphs-102'}
const proposal=(id,changes={})=>({id,...scope,title:id,mnemonic:'读图先数边',explanation:'无向边有两个端点。',source:'合成讲义',links:[],...changes})
export function atlasRequest(db,action,data,owner=user,origin=url,account=accountFor(owner)){
  return worker.fetch(new Request(url+'/api/studyloop/atlas',{method:'POST',
    headers:{'Content-Type':'application/json','X-StudyLoop-Account':account,Origin:origin,...(owner?{'oai-authenticated-user-id':owner}:{})},
    body:JSON.stringify({action,data})}),db.env)
}
function fixture(t){
  const db=database()
  t.after(db.close)
  const request=(...args)=>atlasRequest(db,...args)
  const api=async(...args)=>{
    const res=await request(...args)
    const body=await res.json()
    assert.ok(res.ok,JSON.stringify(body))
    return body
  }
  const setAccess=(permission,expected='off')=>api('permission',{subjectId:scope.subjectId,permission,expected})
  return {db,api,request,setAccess}
}
test('追加迁移不会更改既有目录，身份、来源、目录归属及正文严格校验',async t=>{
  const db=database(':memory:',false)
  t.after(db.close)
  const first=await readFile('drizzle/0007_studyloop_atlas.sql','utf8')
  const index=changes.indexOf(first)
  assert.ok(index>0)
  const sql=changes.slice(index)
  db.store.exec(baseline+'\n'+migration+'\n'+changes.slice(0,index))
  db.store.prepare("INSERT INTO studyloop_imports(owner_id,exam_id,title,subject_id,subject_name,chapter_id,chapter_name,section_id,section_name,imported_at,payload) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .run(user,'ex','合成','sub','科目','ch','第一章','s','小节','2026','{}')
  const before=db.store.prepare('SELECT * FROM studyloop_imports').all()
  db.store.exec(sql)
  const save=(point,...args)=>atlasRequest(db,'save',{point,expectedVersion:0},...args).then(r=>r.status)
  const p=proposal('new',{subjectId:'sub',chapterId:'ch',sectionId:'s'})
  assert.equal(await save(p,''),401)
  assert.equal(await save(p,user,'https://other.invalid'),403)
  assert.equal(await save(p,user,url,accountFor('other')),403)
  assert.equal(await save(p,'other'),400)
  for(const patch of [{chapterId:'graphs-10'},{sectionId:'nothing'},{mnemonic:'   '},{explanation:''},{source:''},{owner:'other'},{status:'confirmed'}])
    assert.equal(await save({...p,...patch}),400)
  assert.equal(await save(p),200)
  assert.deepEqual(db.store.prepare('SELECT * FROM studyloop_imports').all(),before)
})
test('新旧 MCP 发现、科目授权、跨账号隔离和待审稿不覆盖',async t=>{
  const {db,api,request,setAccess}=fixture(t)
  for(const modern of [false,true]){
    const tools=(await rpc(db,'tools/list',{},user,null,modern)).tools
    assert.deepEqual(tools.slice(-2).map(t=>t.name),[list,propose])
    assert.equal(tools.at(-2).annotations.readOnlyHint,true)
  }
  const {subjectId}=scope
  const input={point:proposal('a'),expectedVersion:0}
  const read=(owner=user)=>call(db,list,{subjectId},owner)
  const write=(body=input)=>call(db,propose,body)
  assert.equal((await read()).isError,true)
  assert.equal((await write()).isError,true)
  assert.equal(await setAccess('read'),'read')
  assert.deepEqual((await read()).structuredContent.points,[])
  assert.equal((await write()).isError,true)
  await setAccess('propose','read')
  assert.equal((await request('permission',{subjectId,expected:'read',permission:'off'})).status,409)
  assert.equal((await read('other')).isError,true)
  assert.equal((await read('')).isError,true)
  assert.equal((await call(db,list,{subjectId:'data-structures'})).isError,true)
  assert.equal((await write({...input,action:'confirm'})).isError,true)
  assert.equal((await write()).structuredContent.status,'draft')
  assert.equal((await write()).isError,true)
  assert.deepEqual((await read()).structuredContent.points,[])
  const draft=await api('get',{id:'a'})
  assert.ok(draft.bound&&draft.author==='agent'&&draft.status==='draft')
  assert.equal((await request('get',{id:'a'},'other')).status,404)
  assert.equal((await request('confirm',{id:'a',expectedVersion:1},'other')).status,404)
  assert.deepEqual((await api('history',{id:'a'},'other')).revisions,[])
  assert.deepEqual((await api('list',{subjectId},'other')).items,[])
  assert.equal((await api('confirm',{id:'a',expectedVersion:1})).version,2)
  assert.equal((await read()).structuredContent.points[0].title,'a')
  const change={point:proposal('a',{title:'新版'}),expectedVersion:2}
  assert.equal((await write(change)).structuredContent.status,'draft')
  assert.equal((await read()).structuredContent.points[0].title,'a')
  assert.equal((await api('get',{id:'a'})).draft.title,'新版')
  const old=await api('dismiss',{id:'a',expectedVersion:3})
  assert.equal(old.head,4)
  assert.equal(old.title,'a')
  assert.equal((await write(change)).structuredContent.version,5)
  const confirmed=await api('confirm',{id:'a',expectedVersion:5})
  assert.equal(confirmed.title,'新版')
  await setAccess('off','propose')
  assert.equal((await read()).isError,true)
  assert.equal((await write({...change,expectedVersion:6})).isError,true)
  const history=await api('history',{id:'a'})
  assert.deepEqual(history.revisions.map(r=>r.status),['confirmed','draft','dismissed','draft','confirmed','draft'])
  assert.ok(!JSON.stringify(history).includes('source_session'))
})
test('原子追加、来源、同科目关系、拒稿、统计和分页',async t=>{
  const {api,request,db,setAccess}=fixture(t)
  const {subjectId}=scope
  const save=(id,expectedVersion=0,changes={})=>api('save',{point:proposal(id,changes),expectedVersion})
  const race=await Promise.all([1,2].map(()=>request('save',{point:proposal('a'),expectedVersion:0})))
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
  const link={targetId:'a',type:'prerequisite',source:'讲义 1',inferred:false}
  const bad=async(links,id='b')=>assert.equal((await request('save',{point:proposal(id,{links}),expectedVersion:0})).status,400)
  await bad([link])
  await bad([link],'a2')
  await api('confirm',{id:'a',expectedVersion:1})
  await bad([{...link,source:''}])
  await bad([{...link,targetId:'b'}])
  await bad([link,link])
  await bad([{...link,type:'sibling'}])
  await save('b',0,{links:[link]})
  const found=await api('list',{subjectId})
  assert.equal(found.items[0].links.length,0)
  assert.deepEqual(found.items[1].links,[link])
  assert.deepEqual(await api('counts',{}),[{id:subjectId,total:2,pending:1}])
  assert.equal(await api('dismiss',{id:'b',expectedVersion:1}),null)
  assert.deepEqual(await api('counts',{}),[{id:subjectId,total:1,pending:0}])
  for(let i=0;i<51;i++){
    const id='node'+String(i).padStart(2,'0')
    await save(id)
    await api('confirm',{id,expectedVersion:1})
  }
  const first=await api('list',{subjectId})
  const rest=await api('list',{subjectId,after:first.next})
  assert.equal(first.items.length,48)
  assert.equal(rest.next,null)
  assert.equal(new Set([...first.items,...rest.items].map(item=>item.id)).size,52)
  for(let i=2;i<12;i++)await save('a',i)
  const page=await api('history',{id:'a'})
  assert.equal(page.next,5)
  assert.deepEqual((await api('history',{id:'a',before:page.next})).revisions.map(r=>r.version),[4,3,2,1])
  await setAccess('read')
  const page1=(await call(db,list,{subjectId})).structuredContent
  const page2=(await call(db,list,{subjectId,after:page1.next})).structuredContent
  assert.equal(page1.points.length,4)
  assert.equal(page1.points[0].version,2)
  assert.equal(page2.points[0].id,'node03')
})
