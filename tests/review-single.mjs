import {test} from 'node:test'
import assert from 'node:assert/strict'
import {database,saveSet,workspace,call,user,accountFor,session,url,worker} from './v3-fixture.mjs'

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO3kAAAAASUVORK5CYII='
async function sample(t){
  const db=database()
  t.after(db.close)
  const meta=(await saveSet(db))._meta.studyloop
  assert.equal(meta.singleImageSubmit,true)
  const snapshot=meta.set,at='2026-01-01T12:30:00.000Z'
  const answers=Object.fromEntries(snapshot.exam.questions.map(q=>[q.id,{text:'',images:[],marked:false,selected:[],
    parts:Object.fromEntries(q.parts.map(p=>[p.id,{text:'',images:[]}]))}]))
  answers.q4.parts.a.images=[{name:'test.png',rotation:90,id:'test-png'}]
  const attempt={id:'sim-one',examId:snapshot.exam.id,snapshot,answers,mode:'practice',startedAt:at,submittedAt:at,updatedAt:at,elapsedMs:0}
  const submit={action:'submit',attempt,gradingId:'test-g',image:{imageId:'test-png',dataUrl:png}}
  const counts=()=>['answer_images','submissions'].map(table=>db.store.prepare('SELECT COUNT(*) AS n FROM studyloop_'+table).get().n)
  const http=(body,origin=url,owner=user)=>worker.fetch(new Request(url+'/api/studyloop/review',{method:'POST',
    headers:{'content-type':'application/json','x-studyloop-account':accountFor(owner),'oai-authenticated-user-id':user,origin},
    body:JSON.stringify(body)}),db.env)
  return {db,submit,counts,http}
}

test('单图协议，来源站、账号、题目、图像、唯一引用和总字节数均须通过',async t=>{
  const {db,submit,counts,http}=await sample(t)
  assert.equal((await http(submit,'https://other.invalid')).status,403)
  assert.equal((await http(submit,url,'other-user')).status,403)
  assert.equal((await workspace(db,submit,'other-user')).isError,true)
  for(const change of [
    q=>q.attempt.snapshot.exam.title='伪造题目',
    q=>q.image.imageId='unmatched',
    q=>q.image.dataUrl='data:image/png;base64,ZmFrZQ==',
    q=>q.image.dataUrl=png.replace('png','jpeg'),
    q=>q.image.extra='unexpected',
    q=>q.attempt.answers.q4.parts.a.images=[],
    q=>q.attempt.answers.q4.parts.b.images=[{name:'other.png',rotation:0,id:'other-img'}],
    q=>q.attempt.answers.q4.parts.b.images=[...q.attempt.answers.q4.parts.a.images],
    q=>q.attempt.answers.q4.parts.a.text='测'.repeat(200000),
  ]){
    const bad=structuredClone(submit)
    change(bad)
    assert.equal((await workspace(db,bad)).isError,true)
    assert.ok((await http(bad)).status>=400)
    assert.deepEqual(counts(),[0,0])
  }
})

test('同 ID 重放不会改写，随卷和独立上传共用校验，正文不保存内嵌图',async t=>{
  const {db,submit,counts,http}=await sample(t)
  const ack=await http(submit)
  assert.equal(ack.status,200)
  assert.equal((await ack.json()).uploadedImageId,submit.image.imageId)
  const replay=(await workspace(db,submit))._meta.studyloop
  assert.equal(replay.uploadedImageId,submit.image.imageId)
  assert.equal(replay.sourceMatch,'current')
  const {image,...old}=submit
  assert.equal((await workspace(db,old)).isError,false)
  const upload={action:'upload',attemptId:submit.attempt.id,...image}
  assert.equal((await workspace(db,upload)).isError,false)
  const different=png.slice(0,-4)+'AAAA'
  assert.equal((await workspace(db,{...upload,dataUrl:different})).isError,true)
  assert.equal((await workspace(db,{...submit,image:{...image,dataUrl:different}})).isError,true)
  assert.equal((await workspace(db,{...submit,gradingId:'different'})).isError,true)
  assert.deepEqual(counts(),[1,1])
  const original=db.store.prepare('SELECT payload FROM studyloop_submissions').get().payload
  assert.ok(!original.includes('data:image'))
  assert.equal(JSON.parse(original).answers.q4.parts.a.images[0].rotation,90)
  const ids={attemptId:submit.attempt.id,gradingId:submit.gradingId}
  assert.equal((await call(db,'get_studyloop_submission',ids,user,'other')).isError,true)
  const read=await call(db,'get_studyloop_submission',ids,user,session)
  assert.equal(read.content.find(c=>c.type==='image').data,png.split(',')[1])
})
