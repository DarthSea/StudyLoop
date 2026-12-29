import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir, mkdtemp} from 'node:fs/promises'
import {join} from 'node:path'
import {call, database} from './v3-fixture.mjs'
import {points, populate, post} from '../preview/atlas/fixture.mjs'

test('独立 SQLite 重新打开后保留确认稿、待审稿、版本和科目权限', async t => {
  await mkdir('.test-results', {recursive:true})
  // Never open or reseed the local preview a person might be using.
  const file=join(await mkdtemp('.test-results/atlas-reopen-'), 'synthetic.sqlite')
  const point=points.find(p=>p.title==='Prim 算法')
  const {subjectId,id}=point
  const edited={...point,title:'新讲解 · 重启测试',source:'合成讲义第 3 页'}
  const read=()=>call(db,'list_studyloop_concepts',{subjectId,id})
  let db=database(file)
  t.after(()=>db.close())
  await populate(db)
  const counts=()=>post(db,'counts',{})
  const before=await counts()
  await post(db,'permission',{subjectId,expected:'off',permission:'propose'})
  const proposed=await call(db,'propose_studyloop_concept',{point:edited,expectedVersion:2})
  assert.equal(proposed.structuredContent.status,'draft')
  db.close()

  db=database(file,false)
  const old=await post(db,'get',{id})
  assert.equal(old.title,point.title)
  assert.deepEqual(old.links,point.links)
  assert.equal(old.draft.title,edited.title)
  assert.equal(old.draft.author,'agent')
  assert.equal(old.draft.source,edited.source)
  assert.equal(old.head,3)
  assert.equal((await read()).structuredContent.points[0].title,point.title)
  assert.equal((await counts()).find(r=>r.id===subjectId).pending,1)
  await post(db,'confirm',{id,expectedVersion:3})
  await post(db,'permission',{subjectId,expected:'propose',permission:'off'})
  db.close()

  db=database(file,false)
  assert.equal((await read()).isError,true)
  assert.deepEqual(await counts(),before)
  assert.equal((await post(db,'get',{id})).title,edited.title)
  const history=await post(db,'history',{id})
  assert.deepEqual(history.revisions.map(r=>[r.version,r.status,r.author]),[
    [4,'confirmed','agent'],[3,'draft','agent'],[2,'confirmed','user'],[1,'draft','user']
  ])
  assert.equal(db.store.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
})
