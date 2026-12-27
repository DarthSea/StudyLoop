import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { access, readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import worker from '../hosted-dist/server/index.js'

const origin = 'https://studyloop-test.local'
const owner = 'owner-authenticated'
const other = 'another-account'
const sql = (await Promise.all(['0000_studyloop_imports', '0001_studyloop_review'].map(name =>
  readFile(new URL('../drizzle/' + name + '.sql', import.meta.url), 'utf8')))).join('\n')
const set = {
  type: 'QuestionSet', schemaVersion: 1,
  subject: { id: 'discrete-math', name: '离散数学' },
  chapter: { id: 'graphs-10', name: '第10章 图论' },
  section: { id: 'graphs-102', name: '10.2 图的术语' },
  exam: {
    id: 'plugin-mcp-acceptance', title: '聊天导入验收 · 握手定理',
    questions: [{
      id: 'q1', type: 'single', points: 5,
      prompt: '若无向图 $G$ 的边数为 $4$，度数和是多少？',
      options: [{ id: 'A', text: '$4$' }, { id: 'B', text: '$8$' }],
      tags: ['握手定理'], answer: 'B',
    }],
  },
}
function makeDatabase() {
  const store = new DatabaseSync(':memory:')
  store.exec(sql)
  const DB = { prepare: statement => ({ bind: (...parameters) => ({
    first: async () => store.prepare(statement).get(...parameters) ?? null,
    all: async () => ({ results: store.prepare(statement).all(...parameters) }),
  }) }) }
  return { DB, close: () => store.close() }
}
function author(user) {
  return user ? { 'oai-authenticated-user-id': user } : {}
}
function rpc(db, method, params, user = owner) {
  return worker.fetch(new Request(origin + '/mcp', { method: 'POST', headers: { ...author(user), 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), db).then(response => response.json())
}
function put(db, questionSet = set, user = owner) {
  return rpc(db, 'tools/call', { name: 'import_question_set', arguments: { questionSet } }, user)
}
function get(db, path, user = owner) {
  return worker.fetch(new Request(origin + path, { headers: author(user) }), db)
}
async function installedChrome() {
  for (const candidate of [process.env.STUDYLOOP_CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(Boolean)) {
    try { await access(candidate); return candidate } catch { /* check next */ }
  }
}

test('Sites 工具声明、权限校验、幂等写入与独立访问', async t => {
  const db = makeDatabase()
  t.after(db.close)
  const discovered = await rpc(db, 'server/discover', {}, null)
  assert.deepEqual(discovered.result.supportedVersions, ['2026-07-28'])
  const tools = (await rpc(db, 'tools/list', {}, null)).result.tools
  assert.equal(tools[0].annotations.readOnlyHint, true)
  assert.equal(tools[1].inputSchema.properties.questionSet.properties.schemaVersion.const, 1)
  assert.equal(tools[1].annotations.destructiveHint, false)
  assert.equal((await put(db, set, null)).result.isError, true)
  assert.equal((await get(db, '/api/studyloop/imports', null)).status, 401)
  const catalogue = await rpc(db, 'tools/call', { name: 'list_studyloop_catalog' })
  assert.ok(catalogue.result.structuredContent.sections.some(section => section.id === set.section.id))

  const [a, b] = await Promise.all([put(db), put(db)])
  for (const response of [a, b]) assert.equal(response.result.isError, false)
  assert.equal(a.result.structuredContent.sequence, b.result.structuredContent.sequence)
  assert.deepEqual([a.result.structuredContent.duplicate, b.result.structuredContent.duplicate].sort(), [false, true])
  const link = new URL(a.result.structuredContent.url)
  assert.equal(link.origin, origin)
  assert.equal(link.hash, '#library/discrete-math?paper=plugin-mcp-acceptance')
  assert.equal((await put(db, { ...set, exam: { ...set.exam, title: '同 ID 新内容' } })).result.isError, true)

  const first = await (await get(db, '/api/studyloop/imports?after=0')).json()
  assert.equal(first.rows.length, 1)
  assert.equal(first.rows[0].set.exam.questions[0].answer, 'B')
  const sequence = first.rows[0].sequence
  assert.equal((await get(db, '/api/studyloop/imports/' + sequence, other)).status, 404)
  assert.deepEqual((await (await get(db, '/api/studyloop/imports?after=0', other)).json()).rows, [])
  assert.equal((await put(db, set, other)).result.structuredContent.duplicate, false)
  assert.equal((await get(db, '/api/studyloop/imports?after=-1')).status, 400)
  assert.equal((await put(db, { ...set, exam: { ...set.exam, id: 'invalid-points', questions: [{ ...set.exam.questions[0], points: -5 }] } })).result.isError, true)
})

test('新章节归属一致性与云端收件分页', async t => {
  const db = makeDatabase()
  t.after(db.close)
  const newSet = { ...set, subject: { id:'new-subject', name:'新课程' },
    chapter: { id:'new-chapter', name:'新章节' }, section: { id:'new-section', name:'新小节' } }
  for (let i = 0; i < 10; i++) {
    assert.equal((await put(db, { ...newSet, exam: { ...set.exam, id:'many-' + i } })).result.isError, false)
  }
  const conflicting = await put(db, { ...newSet, subject: { ...newSet.subject, name:'相同 ID 的冲突名称' }, exam: { ...set.exam, id:'scope-conflict' } })
  assert.equal(conflicting.result.isError, true)
  assert.match(conflicting.result.content[0].text, /重新查询题库目录/)
  const page = await (await get(db, '/api/studyloop/imports?after=0')).json()
  assert.equal(page.rows.length, 8)
  assert.equal(page.more, true)
  const next = await (await get(db, '/api/studyloop/imports?after=' + page.rows.at(-1).sequence)).json()
  assert.equal(next.rows.length, 2)
  assert.equal(next.more, false)
  const catalogue = await rpc(db, 'tools/call', { name: 'list_studyloop_catalog' })
  assert.ok(catalogue.result.structuredContent.chapters.some(ch => ch.id === 'new-chapter' && ch.subjectId === 'new-subject'))
})

test('浏览器从同一个 Worker 拉取后自动入库，深链接可直接开始答题', { timeout: 30000 }, async t => {
  const db = makeDatabase()
  t.after(db.close)
  const link = (await put(db)).result.structuredContent.url
  const browser = await chromium.launch({ headless:true, executablePath:await installedChrome(), timeout:15000 })
  t.after(() => browser.close())
  const context = await browser.newContext()
  await context.route(origin + '/**', async route => {
    const req = route.request()
    const response = await worker.fetch(new Request(req.url(), { method: req.method(), headers: author(owner) }), db)
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(link)
  await page.getByRole('dialog', { name: set.exam.title }).waitFor()
  await page.getByRole('button', { name:'进入答题', exact:true }).click()
  await page.locator('.choice .katex').first().waitFor()
  assert.equal(await page.getByText('若无向图', { exact:false }).count() > 0, true)
  await page.goto(origin + '/#cloud')
  await page.getByRole('heading', { name:'聊天导入', exact:true }).waitFor()
  await page.getByRole('button', { name:'打开试卷', exact:true }).waitFor()
  assert.equal(await page.getByText('可作答', { exact:true }).count(), 1)
  await page.reload()
  await page.getByRole('button', { name:'打开试卷', exact:true }).waitFor()
  const saved = await page.evaluate(async examId => {
    const open = indexedDB.open('StudyLoop', 1)
    const db = await new Promise(resolve => open.onsuccess = () => resolve(open.result))
    const req = db.transaction('state').objectStore('state').get('workspace')
    return new Promise(resolve => req.onsuccess = () => {
      db.close()
      const picks = req.result.papers.filter(p => p.id === examId)
      resolve({ papers:picks.length, cursor:req.result.cloudImport.cursor })
    })
  }, set.exam.id)
  assert.equal(saved.papers, 1)
  assert.ok(saved.cursor > 0)
  assert.deepEqual(errors, [])
})

test('桌面和 GPT 共用云端目录，拒绝跨账号、跨站和无登录写入', async t=>{
  const db = makeDatabase()
  t.after(db.close)
  const path='/api/studyloop/desktop'
  const {account}=await (await get(db,path)).json()
  const post=(user,from=origin,name='import_question_set')=>worker.fetch(new Request(origin+path,{
    method:'POST',headers:{...author(user),'Content-Type':'application/json','Origin':from,'X-StudyLoop-Account':account},
    body:JSON.stringify({name,arguments:{questionSet:set}}),
  }),db)
  assert.equal((await post(null)).status,401)
  assert.equal((await post(other)).status,403)
  assert.equal((await post(owner,'https://other.invalid')).status,403)
  assert.equal((await post(owner,origin,'delete')).status,400)
  const saved=await (await post(owner)).json()
  assert.equal(saved.result.structuredContent.duplicate,false)
  assert.equal((await put(db)).result.structuredContent.duplicate,true)
  assert.equal((await rpc(db,'tools/call',{name:'list_studyloop_catalog'})).result.structuredContent.recent[0].examId,set.exam.id)
  assert.deepEqual((await rpc(db,'tools/call',{name:'list_studyloop_catalog'},other)).result.structuredContent.recent,[])
})

