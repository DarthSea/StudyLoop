import {test} from 'node:test'
import assert from 'node:assert/strict'
import {call,data,user,saveSet,url} from './v3-fixture.mjs'
import {materialEnv,pack} from './material-env.mjs'
const meta={title:'图论讲义',subject:'离散数学',chapter:'图的术语',year:'2026',kind:'讲义',format:'PDF',filename:'handouts.pdf',mime:'application/pdf'}
const pdf=Buffer.from('%PDF-1.4\n%test envelope\n%%EOF')
const content='对每条边计数两次。'.repeat(475)+'📝'
const payload=pack(pdf,meta,['摘要',content])
test('私有资料、按页检索与引用、草稿、导入后删除保持快照',async t=>{
  const db=materialEnv(),req=db.request
  t.after(()=>db.close())
  assert.equal((await req('upload',payload,'')).status,401)
  assert.equal((await req('upload',payload,user,'https://other.invalid')).status,403)
  assert.equal((await req('upload',payload,user,url,'mismatch')).status,403)
  assert.equal((await req('upload',pack(pdf,{...meta,filename:'xx.png'},['']))).status,400)
  assert.equal((await req('upload',pack(pdf,{...meta,filename:'../f.pdf'},['']))).status,400)
  assert.equal(db.files.size,0)
  const upload=await req('upload',payload)
  const saved=await upload.json()
  assert.equal(upload.status,201,JSON.stringify(saved))
  const {id,revision}=saved.file
  assert.equal((await req('upload',payload)).status,409)
  assert.equal(db.files.size,1)
  assert.equal((await req('original',{id},'other')).status,404)
  assert.equal((await req('page',{id,position:1},'other')).status,404)
  const r=await req('original',{id})
  assert.match(r.headers.get('Content-Disposition'),/^attachment/)
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),pdf)
  const s='search_studyloop_materials',get='read_studyloop_material'
  assert.equal((await call(db,s,{query:'计数'},'other')).structuredContent.results.length,0)
  assert.equal((await call(db,get,{id,position:2},'other')).isError,true)
  const result=(await call(db,s,{query:'计数',chapter:'术语'})).structuredContent.results
  assert.equal(result.length,1);assert.equal(result[0].position,2);assert.ok(result[0].match.length<=140)
  assert.equal(result[0].url,url+'/#materials/'+id+'/2')
  const a=(await call(db,get,{id,position:2})).structuredContent,b=(await call(db,get,{id,position:2,offset:a.nextOffset})).structuredContent
  assert.equal(a.nextOffset,3000);assert.equal(a.text+b.text,content);assert.equal(b.nextOffset,null)
  assert.equal((await call(db,get,{id,position:3})).isError,true)
  const draft={file:id,id:crypto.randomUUID(),type:'原题',page:2,text:'原题',excerpt:'对每条边'}
  assert.equal((await req('draft',draft)).status,400)
  assert.equal((await req('draft',{...draft,text:draft.excerpt})).status,200)
  const q=structuredClone(data);q.exam.questions[0].citations=[a.citationOptions[1]]
  assert.equal((await call(db,'import_question_set',{questionSet:q},'other')).isError,true)
  const fake=structuredClone(q);fake.exam.questions[0].citations[0].position=3
  assert.equal((await saveSet(db,fake)).isError,true)
  const set=await saveSet(db,q)
  assert.ok(!set.isError,set.content?.[0]?.text)
  const update={id,revision,changes:{title:'更新图论讲义',chapter:meta.chapter,subject:meta.subject,year:'2026',kind:'教材'}}
  assert.equal((await req('edit',update)).status,200)
  assert.equal((await req('edit',update)).status,409)
  assert.equal((await req('remove',{id,revision:2},'other')).status,404)
  assert.equal((await req('remove',{id,revision})).status,409)
  assert.equal((await req('remove',{id,revision:2})).status,200)
  assert.equal(db.files.size,0);assert.equal((await req('original',{id})).status,404)
  for(const t of ['studyloop_material_parts','studyloop_materials','studyloop_material_drafts'])assert.equal(db.store.prepare('SELECT count(*) n FROM '+t).get().n,0)
  assert.deepEqual(JSON.parse(db.store.prepare('SELECT payload FROM studyloop_imports').get().payload).exam.questions[0].citations,q.exam.questions[0].citations)
  assert.equal((await saveSet(db,q)).structuredContent.duplicate,true)
})
test('存储失败回收、重试删除、按需取图和容量拦截',async t=>{
  const db=materialEnv(),req=db.request,bucket=db.env.BUCKET
  t.after(()=>db.close())
  const put=bucket.put,del=bucket.delete
  bucket.put=async (key,value)=>{await put(key,value);throw Error('offline')}
  assert.equal((await req('upload',payload)).status,503)
  assert.equal(db.files.size,0)
  bucket.put=put
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
  const img=pack(image,{...meta,format:'图片',mime:'image/png',filename:'x.png'},[''])
  const {file}=await (await req('upload',img)).json(),key={id:file.id,revision:file.revision}
  const m='read_studyloop_material',args={id:file.id,position:1}
  assert.equal((await call(db,m,args)).content.length,1)
  assert.equal((await call(db,m,{...args,includeImage:true})).content[1].data,image.toString('base64'))
  db.store.exec('UPDATE studyloop_materials SET bytes=134217728')
  assert.equal((await req('upload',payload)).status,413);assert.equal(db.files.size,1)
  bucket.delete=async()=>{throw Error('offline')}
  assert.equal((await req('remove',key)).status,503)
  assert.equal((await call(db,m,args)).isError,true)
  assert.equal((await (await req('list',{})).json()).files[0].status,'deleting')
  bucket.delete=del
  assert.ok((await req('remove',key)).ok)
  assert.equal(db.files.size,0)
})
