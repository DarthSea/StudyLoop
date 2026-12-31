import test from 'node:test'
import assert from 'node:assert/strict'
import { loadModule } from './ai-fixture.mjs'
import { database, worker, accountFor, url, user, data } from './v3-fixture.mjs'

function postAi(db, body, { owner = user, origin = url, account = owner ? accountFor(owner) : '', extra = {} } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(origin ? { Origin: origin } : {}),
    ...(account ? { 'X-StudyLoop-Account': account } : {}),
    ...(owner ? { 'oai-authenticated-user-id': owner } : {}),
    ...extra,
  }
  return worker.fetch(new Request(url + '/api/studyloop/ai', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), db.env)
}

test('Worker /api/studyloop/ai 权限校验、密钥状态隔离、SSRF 拦截与 deepseek-flash 多模态代理转发', async t => {
  const db = database()
  t.after(db.close)

  // 1. Auth & CSRF checks
  assert.equal((await postAi(db, { action: 'status' }, { owner: null })).status, 401)
  assert.equal((await postAi(db, { action: 'status' }, { origin: 'https://evil.example' })).status, 403)
  assert.equal((await postAi(db, { action: 'status' }, { account: '0'.repeat(64) })).status, 403)

  // 2. Status never leaks server secret
  db.env.DEEPSEEK_API_KEY = 'sk-secret-do-not-leak-999'
  const statusRes = await postAi(db, { action: 'status' })
  assert.equal(statusRes.status, 200)
  const statusBody = await statusRes.json()
  assert.equal(statusBody.serverKeyConfigured, true)
  assert.equal(statusBody.defaultLlmModel, 'deepseek-flash')
  assert.equal(statusBody.defaultVlmModel, 'deepseek-flash')
  assert.equal(JSON.stringify(statusBody).includes('sk-secret'), false)
  db.env.DEEPSEEK_BASE_URL = 'https://provider.example/' + db.env.DEEPSEEK_API_KEY
  const invalid = await postAi(db, { action: 'status' })
  assert.equal(invalid.status, 500)
  assert.ok(!(await invalid.text()).includes(db.env.DEEPSEEK_API_KEY))
  delete db.env.DEEPSEEK_BASE_URL

  // 3. SSRF protection blocks private/loopback/non-HTTPS base URLs by default
  for (const badBase of [
    'http://169.254.169.254/latest',
    'http://127.0.0.1:8080',
    'https://localhost:8443/v1',
    'https://10.0.0.8/v1',
    'https://192.168.1.1/v1',
    'https://172.20.0.1/v1',
  ]) {
    const r = await postAi(db, {
      action: 'chat',
      baseUrl: badBase,
      modality: 'llm',
      messages: [{ role: 'user', content: 'hi' }],
    })
    assert.equal(r.status, 400, `Expected SSRF block for ${badBase}`)
  }

  // 4. Thinking parameter mapping & multimodal VLM forwarding via env.aiFetch
  const calls = []
  db.env.aiFetch = async (targetUrl, init) => {
    calls.push({ url: String(targetUrl), headers: init.headers, body: JSON.parse(init.body) })
    return Response.json({
      id: 'cmpl-1',
      model: 'deepseek-flash',
      choices: [{ message: { role: 'assistant', content: '{"ok":true}', reasoning_content: 'checked image' } }],
      usage: { total_tokens: 42 },
    })
  }

  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
  const vlmRes = await postAi(db, {
    action: 'chat',
    baseUrl: 'https://api.deepseek.com/v1/',
    modality: 'vlm',
    reasoningEffort: 'low',
    jsonMode: true,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: '识别公式' },
        { type: 'image_url', image_url: { url: png, detail: 'high' } },
      ],
    }],
  })
  assert.equal(vlmRes.status, 200)
  const vlmJson = await vlmRes.json()
  assert.equal(vlmJson.content, '{"ok":true}')
  assert.equal(vlmJson.reasoning, 'checked image')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.deepseek.com/v1/chat/completions')
  assert.equal(calls[0].headers.Authorization, 'Bearer sk-secret-do-not-leak-999')
  assert.equal(calls[0].body.model, 'deepseek-flash')
  assert.equal(calls[0].body.reasoning_effort, 'low')
  assert.equal('temperature' in calls[0].body, false)
  assert.deepEqual(calls[0].body.response_format, { type: 'json_object' })
  assert.equal(calls[0].body.messages[0].content[1].image_url.url, png)

  // 5. reasoningEffort === 'none' sends thinking: { type: 'disabled' }
  const fastRes = await postAi(db, {
    action: 'chat',
    apiKey: 'sk-client-override-123',
    modality: 'llm',
    reasoningEffort: 'none',
    messages: [{ role: 'user', content: 'ping' }],
  })
  assert.equal(fastRes.status, 200)
  assert.equal(calls[1].headers.Authorization, 'Bearer sk-client-override-123')
  assert.deepEqual(calls[1].body.thinking, { type: 'disabled' })
  assert.equal('reasoning_effort' in calls[1].body, false)
})

const chat = { action: 'chat', messages: [{ role: 'user', content: 'ping' }] }
const ok = () => Response.json({ choices: [{ message: { content: 'OK' } }] })

test('代理只向预置端点发送服务端密钥，自定义地址须自带密钥，禁止自动重定向', async t => {
  const db = database()
  t.after(db.close)
  const calls = []
  db.env.aiFetch = async (url, init) => { calls.push({ url, init }); return ok() }
  assert.equal((await postAi(db, chat)).status, 400)
  db.env.DEEPSEEK_API_KEY = 'server-test-only'
  db.env.DEEPSEEK_BASE_URL = 'https://provider.example/v1/'
  for (const baseUrl of ['https://other.example', 'https://provider.example/other', 'https://provider.example:8443/v1']) {
    assert.equal((await postAi(db, { ...chat, baseUrl })).status, 400)
  }
  assert.equal(calls.length, 0)
  assert.equal((await postAi(db, chat)).status, 200)
  assert.equal(calls[0].url, 'https://provider.example/v1/chat/completions')
  assert.equal(calls[0].init.redirect, 'error')
  assert.equal((await postAi(db, { ...chat, baseUrl: 'https://other.example/v1', apiKey: 'own-test-only' })).status, 200)
  assert.equal(calls[1].init.headers.Authorization, 'Bearer own-test-only')
})

test('代理拒绝内网、保留地址和无效 URL，本地测试开关仅放行回环模拟服务', async t => {
  const db = database()
  t.after(db.close)
  let calls = 0
  db.env.aiFetch = async () => { calls++; return ok() }
  const send = baseUrl => postAi(db, { ...chat, apiKey: 'local-test-only', baseUrl })
  for (const base of ['https://localhost.', 'https://a.localhost.', 'https://[::1]', 'https://[::]', 'https://[fd00::1]',
    'https://[fe90::1]', 'https://[::ffff:127.0.0.1]', 'https://[::ffff:192.168.0.1]', 'https://169.254.169.254',
    'https://0.0.0.0', 'https://127.0.0.4', 'https://100.64.0.1', 'https://172.31.0.1', 'https://metadata.google.internal',
    'https://name:pass@provider.example', 'https://provider.example/?token=abc', 'https://provider.example/#abc', 'http://example.org']) {
    assert.equal((await send(base)).status, 400, base)
  }
  db.env.STUDYLOOP_ALLOW_LOCAL_AI = '1'
  assert.equal((await send('https://10.0.0.1')).status, 400)
  assert.equal(calls, 0)
  assert.equal((await send('http://127.0.0.1:4567')).status, 200)
  assert.equal((await send('https://fc.provider.example')).status, 200)
})

test('代理按字节限制声明长度和流式请求体，拒绝无效 MIME 与 JSON', async t => {
  const db = database()
  t.after(db.close)
  const status = { action: 'status' }
  assert.equal((await postAi(db, status, { origin: null })).status, 403)
  assert.equal((await postAi(db, status, { account: null })).status, 403)
  assert.equal((await postAi(db, status, { extra: { 'Content-Type': 'application/jsonp' } })).status, 415)
  assert.equal((await postAi(db, '{')).status, 400)
  assert.equal((await postAi(db, status, { extra: { 'Content-Length': '12000001' } })).status, 413)
  const base = JSON.stringify({ ...status, padding: '' })
  const n = 12000000 - Buffer.byteLength(base)
  const padded = base.replace('""', '"' + '字'.repeat(Math.floor(n / 3)) + 'x'.repeat(n % 3) + '"')
  assert.equal((await postAi(db, padded)).status, 200)
  assert.equal((await postAi(db, padded + ' ')).status, 413)
})

test('代理映射全部推理强度，支持长试卷的多模态消息', async t => {
  const db = database()
  t.after(db.close)
  db.env.DEEPSEEK_API_KEY = 'test-secret'
  let body
  db.env.aiFetch = async (_, init) => { body = JSON.parse(init.body); return ok() }
  for (const reasoningEffort of ['none', 'low', 'high', 'max']) {
    const r = await postAi(db, { ...chat, reasoningEffort, jsonMode: true, maxTokens: 1024 })
    assert.equal(r.status, 200)
    assert.equal(body.max_tokens, 1024)
    assert.equal(body.response_format.type, 'json_object')
    if (reasoningEffort === 'none') {
      assert.deepEqual(body.thinking, { type: 'disabled' })
      assert.ok(!('reasoning_effort' in body))
    } else {
      assert.equal(body.reasoning_effort, reasoningEffort)
      assert.ok(!('thinking' in body || 'temperature' in body))
    }
  }
  const content = Array.from({ length: 26 }, (_, i) => ({ type: 'text', text: '第' + i + '题' }))
  content.push({ type: 'image_url', image_url: { url: 'data:image/png;base64,AQ==' } })
  assert.equal((await postAi(db, { ...chat, modality: 'vlm', messages: [{ role: 'user', content }] })).status, 200)
  assert.equal(body.messages[0].content.length, content.length)
})

test('上游错误分类、畸形响应与密钥脱敏', async t => {
  const db = database()
  t.after(db.close)
  const key = 'test.provider.token-456'
  db.env.DEEPSEEK_API_KEY = key
  for (const [status, expected, pattern] of [[401,400,/密钥无效/],[403,400,/密钥无效/],[402,400,/余额不足/],
    [429,429,/频率受限/],[422,400,/参数错误/],[500,502,/暂不可用/],[503,502,/暂不可用/]]) {
    db.env.aiFetch = async () => Response.json({ error: { message: 'bad ' + key + ' sk-dummy78901234' } }, { status })
    const r = await postAi(db, chat)
    assert.equal(r.status, expected)
    const message = (await r.json()).error
    assert.match(message, pattern)
    assert.ok(!message.includes(key) && !message.includes('dummy78901234'))
  }
  db.env.aiFetch = async () => new Response('{')
  const malformed = await postAi(db, chat)
  assert.equal(malformed.status, 502)
  assert.match((await malformed.json()).error, /JSON/)
  db.env.aiFetch = async () => Response.json({ choices: [{ message: { content: ' ' } }] })
  assert.equal((await postAi(db, chat)).status, 502)
  db.env.aiFetch = async () => Response.json({ choices: [{ message: { content: key } }], model: key, usage: { value: key } })
  assert.ok(!(await (await postAi(db, chat)).text()).includes(key))
})

test('aiCore 归一化：非法中文 ID 修正、选定目录复用、未作答强制 0 分与综合题小问分值对齐', async t => {
  const { extractJsonFromAi, normalizeAiQuestionSet, normalizeAiGrade } = await loadModule(t, 'src/aiCore.ts')
  const { questionSetSchema, checkGrade } = await loadModule(t, 'src/model.ts')

  // Markdown fenced JSON extraction
  const parsed = extractJsonFromAi('下面是结果：\n```json\n{"hello":"world"}\n```\n')
  assert.deepEqual(parsed, { hello: 'world' })

  // QuestionSet normalization with Chinese IDs and mismatched composite points
  const rawSet = {
    subject: { id: '离散数学!', name: '离散数学' },
    chapter: { id: '图论章节', name: '第10章 图论' },
    section: { id: '握手定理小节', name: '10.2 图的术语' },
    exam: {
      id: '试卷 01',
      title: 'AI 生成图论练习',
      kind: '小节测验',
      questions: [
        {
          id: '第一题',
          type: 'single',
          points: 5,
          prompt: '无向图一条边贡献多少度？',
          options: [{ id: 'A', text: '1' }, { id: 'B', text: '2' }],
          answer: 'B',
        },
        {
          id: '综合题#2',
          type: 'composite',
          points: 99, // mismatched total, should reconcile to 4 + 6 = 10
          prompt: '回答以下两问',
          options: [{ id: 'A', text: '不应存在的选项' }],
          parts: [
            { id: '小问1', prompt: '求度数和', points: 4, answer: '2|E|' },
            { id: '小问2', prompt: '证明奇度点为偶数', points: 6, answer: '握手定理' },
          ],
        },
      ],
    },
  }
  const sets = normalizeAiQuestionSet(rawSet, {
    subject: data.subject,
    chapter: data.chapter,
    section: data.section,
    existingPaperIds: new Set(['v3-graph-sheet']),
  })
  assert.equal(sets.length, 1)
  assert.deepEqual(questionSetSchema.parse(sets[0]), sets[0])
  const [unscoped] = normalizeAiQuestionSet(rawSet)
  questionSetSchema.parse(unscoped)
  for (const item of [unscoped.subject, unscoped.chapter, unscoped.section, ...unscoped.exam.questions,
    ...unscoped.exam.questions[1].parts]) assert.match(item.id, /^[A-Za-z0-9][A-Za-z0-9_-]*$/)
  assert.deepEqual(sets[0].subject, data.subject)
  assert.deepEqual(sets[0].chapter, data.chapter)
  assert.deepEqual(sets[0].section, data.section)
  assert.match(sets[0].exam.id, /^[A-Za-z0-9][A-Za-z0-9_-]*$/)
  assert.equal(sets[0].exam.questions[1].points, 10)
  assert.deepEqual(sets[0].exam.questions[1].options, [])

  // Grade normalization enforces 0 on unanswered questions/subparts and reconciles part sums
  const [parsedSnapshot] = normalizeAiQuestionSet(data, {
    subject: data.subject,
    chapter: data.chapter,
    section: data.section,
    editingId: data.exam.id,
  })
  const now = '2026-12-31T02:00:00.000Z'
  const answers = Object.fromEntries(parsedSnapshot.exam.questions.map(q => [q.id, {
    text: '', images: [], marked: false, selected: [],
    parts: Object.fromEntries(q.parts.map(p => [p.id, { text: '', images: [] }])),
  }]))
  answers.q1.selected = ['B'] // answered
  // q2, q3, q5 unanswered!
  answers.q4.parts.a.text = '度数均为 3，边数 9' // only subpart 'a' answered; b, c, d unanswered!
  const attempt = {
    id: 'attempt-ai-1',
    examId: parsedSnapshot.exam.id,
    snapshot: parsedSnapshot,
    mode: 'practice',
    answers,
    startedAt: now,
    updatedAt: now,
    submittedAt: now,
    elapsedMs: 12000,
  }
  const state = {
    subjects: [data.subject],
    chapters: [{ ...data.chapter, subjectId: data.subject.id }],
    sections: [{ ...data.section, chapterId: data.chapter.id }],
    papers: [],
    attempts: [attempt],
    grades: [],
    corrections: [],
    theme: 'system',
  }
  const rawGrade = {
    advice: '继续巩固欧拉回路判定。',
    results: [
      { questionId: 'q1', score: 2, explanation: '正确' },
      { questionId: 'q2', score: 3, explanation: 'AI 误给未作答题满分' },
      { questionId: 'q3', score: 0 },
      {
        questionId: 'q4',
        score: 18,
        parts: [
          { id: 'a', score: 5, feedback: '超出满分 4 分应被钳制到 4 分' },
          { id: 'b', score: 5, feedback: '未作答小问应强制为 0 分' },
        ],
      },
      // q5 omitted by LLM — normalizer should fill 0
    ],
  }
  const checked = normalizeAiGrade(attempt, state, rawGrade, 'DeepSeek (deepseek-flash)')
  const corrected = normalizeAiGrade(attempt, state, { ...rawGrade, subjectId: '非法科目', attemptId: '答卷', examId: '测验', gradingId: '批改' })
  assert.equal(checkGrade(state, corrected.grade).attempt.id, attempt.id)
  assert.equal(checked.grade.gradedBy, 'DeepSeek (deepseek-flash)')
  const byId = Object.fromEntries(checked.grade.results.map(r => [r.questionId, r]))
  assert.equal(byId.q1.score, 2)
  assert.equal(byId.q2.score, 0) // unanswered -> 0
  assert.equal(byId.q4.parts.find(p => p.id === 'a').score, 4) // clamped to max 4
  assert.equal(byId.q4.parts.find(p => p.id === 'b').score, 0) // unanswered part -> 0
  assert.equal(byId.q4.parts.find(p => p.id === 'c').score, 0) // missing part -> 0
  assert.equal(byId.q4.score, 4) // sum of parts
  assert.equal(byId.q5.score, 0) // missing question -> 0
  assert.equal(checked.total, 6)
  assert.equal(checkGrade(state, checked.grade).total, 6)
  assert.deepEqual(parsedSnapshot.exam.questions[3].graph, data.exam.questions[3].graph)
  assert.throws(() => normalizeAiGrade(attempt, state, {}), /评分/)
  assert.throws(() => normalizeAiGrade(attempt, state, { results: rawGrade.results.slice(1) }), /q1/)
  assert.throws(() => normalizeAiGrade(attempt, state, { results: rawGrade.results.slice(0, 3) }), /q4/)
  const partial = structuredClone(rawGrade)
  partial.results[3].parts.shift()
  assert.throws(() => normalizeAiGrade(attempt, state, partial), /q4.*a/)
  assert.throws(() => normalizeAiGrade(attempt, state, { results: [...rawGrade.results, rawGrade.results[0]] }), /重复/)
  const nan = structuredClone(rawGrade)
  nan.results[0].score = null
  assert.throws(() => normalizeAiGrade(attempt, state, nan), /q1/)
})
