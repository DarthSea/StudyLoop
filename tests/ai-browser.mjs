import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { lab } from './review-lab.mjs'
import { readWorkspace, writeFormula } from './ai-fixture.mjs'
import { visualChecks } from './visual-checks.mjs'
import { chrome, site, url, click } from './v3-fixture.mjs'
import { materialEnv } from './material-env.mjs'

const sample = f => readFile(new URL('./fixtures/' + f, import.meta.url))

test('静态 dist 经 serve.mjs CSP 直连随机端口兼容端点，完成生成、预览与保存', { timeout: 45000 }, async t => {
  const child = spawn(process.execPath, ['serve.mjs'], {
    env: { ...process.env, STUDYLOOP_PORT: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => child.kill())
  const [line] = await once(child.stdout, 'data')
  const origin = new URL(line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]).origin
  const requests = []
  const upstream = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Methods', 'POST')
    res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type')
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    let raw = ''
    for await (const chunk of req) raw += chunk
    requests.push({ path: req.url, method: req.method, auth: req.headers.authorization, body: JSON.parse(raw) })
    res.setHeader('Content-Type', 'application/json')
    const content = JSON.stringify({ exam: { id: 'static-ai', title: '静态直连验收', questions: [
      { id: '题一', prompt: '计算 $2+3$。', type: 'calculation', points: 5, answer: '5' },
    ] } })
    res.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  t.after(() => upstream.close())
  const endpoint = 'http://127.0.0.1:' + upstream.address().port
  const browser = await chrome()
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const unexpected = []
  page.on('request', req => {
    if (req.url().includes('/api/studyloop/') || ![origin, endpoint].includes(new URL(req.url()).origin)) unexpected.push(req.url())
  })
  const response = await page.goto(origin + '/#settings')
  assert.match(response.headers()['content-security-policy'], /connect-src 'self' https: http:\/\/127\.0\.0\.1:\* http:\/\/localhost:\*/)
  await page.getByLabel('接口地址', { exact: true }).waitFor()
  assert.equal(await page.locator('a:is([href="#tasks"],[href="#records"],[href="#materials"],[href="#atlas"],[href="#cloud"])').count(), 0)
  for (const route of ['tasks','records','materials','atlas','cloud']) {
    await page.goto(origin + '/#' + route)
    await page.getByText('没有找到这条记录',{exact:true}).waitFor()
  }
  await page.goto(origin + '/#import?tab=ai')
  assert.ok(await page.getByRole('button', {name:'AI 生成并预览'}).isDisabled())
  await page.goto(origin + '/#settings')
  await page.getByLabel('接口地址', { exact: true }).fill(endpoint + '/v1/chat/completions/')
  await page.getByLabel('API 密钥').fill('test-browser-direct')
  await page.getByLabel('推理强度').selectOption('high')
  await click(page, '保存 AI 配置')
  await page.goto(origin + '/#import')
  await click(page, 'AI 出题与识图')
  const photo = { name: 'page.png', mimeType: 'image/png', buffer: await sample('cache.png') }
  await page.getByLabel('上传试卷或教材图片').setInputFiles(Array(7).fill(photo))
  await page.getByText(/单次最多添加 6 张/).waitFor()
  await page.getByLabel('出题要求或识图说明').fill('加法练习')
  await page.getByLabel(/目标题数/).fill('21')
  await click(page, 'AI 生成并预览')
  await page.getByText(/题数须为/).waitFor({ timeout: 2500 })
  await page.getByLabel(/目标题数/).fill('1')
  assert.equal(requests.length, 0)
  await click(page, 'AI 生成并预览')
  await page.getByRole('region', { name: '导入预览' }).waitFor()
  await click(page, '确认导入')
  await page.locator('.paper-row').filter({ hasText: '静态直连验收' }).waitFor()
  assert.equal(requests.length, 1)
  const [request] = requests
  assert.equal(request.method, 'POST')
  assert.equal(request.path, '/v1/chat/completions')
  assert.equal(request.auth, 'Bearer test-browser-direct')
  assert.equal(request.body.reasoning_effort, 'high')
  assert.ok(!('temperature' in request.body))
  assert.equal(request.body.model, 'deepseek-flash')
  assert.equal(request.body.response_format.type, 'json_object')
  assert.match(request.body.messages.at(-1).content, /加法练习/)
  assert.deepEqual(unexpected, [])
})

test('托管预置模型与地址生效，浏览器拒绝写入时不虚报密钥已保存或清除', async t => {
  const db = materialEnv()
  const browser = await chrome()
  t.after(async () => { await browser.close(); db.close() })
  db.env.DEEPSEEK_API_KEY = 'provider-secret-for-test'
  db.env.DEEPSEEK_BASE_URL = 'https://model.example/v1'
  db.env.DEEPSEEK_MODEL = 'provider-default'
  const calls = []
  db.env.aiFetch = async (target, init) => {
    calls.push([target, JSON.parse(init.body).model])
    return Response.json({ choices: [{ message: { content: '{"ok":true,"modality":"llm","summary":"配置正常"}' } }] })
  }
  const page = await site(browser, db)
  await page.goto(url + '/#settings')
  await page.getByText('服务端已预置密钥', { exact: true }).waitFor()
  assert.equal(calls.length, 0)
  await click(page, '测试 LLM')
  await page.getByText(/配置正常/).waitFor()
  assert.deepEqual(calls, [['https://model.example/v1/chat/completions', 'provider-default']])
  const key = page.getByLabel('API 密钥')
  await key.fill('local-test-key')
  await click(page, '保存 AI 配置')
  await page.getByText('本机密钥已配置', { exact: true }).waitFor()
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (name, value) {
      if (name.startsWith('studyloop-ai-config:')) throw new DOMException('full', 'QuotaExceededError')
      return original.call(this, name, value)
    }
  })
  await click(page, '清除本机密钥')
  await page.getByText(/无法写入浏览器/).waitFor()
  assert.equal(await key.inputValue(), 'local-test-key')
  await page.reload()
  await click(page, '清除本机密钥')
  await page.reload()
  assert.equal(await key.inputValue(), '')
  // An explicit official address must not silently send data to a custom server default.
  await page.getByLabel('接口地址', { exact: true }).fill('https://api.deepseek.com')
  await click(page, '保存 AI 配置')
  await page.getByText('未配置密钥', { exact: true }).waitFor()
  assert.ok(await page.getByRole('button', { name: '测试 LLM', exact: true }).isDisabled())
  assert.ok(await page.getByRole('button', { name: '测试 VLM 识图', exact: true }).isDisabled())
  await page.getByRole('alert').filter({ hasText: /自定义 AI 接口地址/ }).waitFor()
  assert.equal(calls.length, 1)
})

test('连通性测试拒绝失败、模态不符和色块识别错误的响应，测试草稿不覆盖已保存配置', async t => {
  const db = materialEnv()
  const browser = await chrome()
  t.after(async () => { await browser.close(); db.close() })
  const replies = [
    { ok: false, modality: 'llm', summary: '失败' },
    { ok: true, modality: 'vlm', summary: '模态不符' },
    { ok: true, modality: 'vlm', color: 'blue', summary: '颜色不符' },
    { ok: true, modality: 'vlm', color: 'red', summary: '色块正确' },
  ]
  const calls = []
  db.env.aiFetch = async (target, init) => {
    calls.push({ target, auth: init.headers.Authorization, body: JSON.parse(init.body) })
    return Response.json({ choices: [{ message: { content: JSON.stringify(replies.shift()) } }] })
  }
  const page = await site(browser, db)
  await page.goto(url + '/#settings')
  const section = page.getByRole('region', { name: 'AI 模型对接' })
  const key = section.getByLabel('API 密钥')
  await key.fill('test-saved')
  await click(page, '保存 AI 配置')
  await key.fill('test-draft')
  for (const label of ['测试 LLM', '测试 LLM', '测试 VLM 识图']) {
    await click(page, label)
    await section.getByRole('button', { name: label, exact: true }).waitFor()
    assert.equal(await section.getByRole('alert').count(), 1, await section.locator('.notice').innerText())
  }
  await click(page, '测试 VLM 识图')
  await section.getByText(/连通成功.*色块正确/).waitFor()
  assert.equal(calls.length, 4)
  assert.ok(calls.every(call => call.auth === 'Bearer test-draft'))
  const img = calls.at(-1).body.messages.at(-1).content.find(part => part.type === 'image_url')
  assert.deepEqual(await page.evaluate(async src => {
    const image = new Image()
    image.src = src
    await image.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(image, 0, 0)
    return [...ctx.getImageData(32, 32, 1, 1).data]
  }, img.image_url.url), [255, 0, 0, 255])
  await page.reload()
  assert.equal(await key.inputValue(), 'test-saved')
})

test('更换接口时不沿用之前的本机密钥，拒绝无效地址且不改写已保存配置', async t => {
  const db = materialEnv()
  const browser = await chrome()
  t.after(async () => { await browser.close(); db.close() })
  const calls = []
  db.env.aiFetch = async target => { calls.push(target); return Response.json({}) }
  const page = await site(browser, db)
  await page.goto(url + '/#settings')
  const key = page.getByLabel('API 密钥')
  const address = page.getByLabel('接口地址', { exact: true })
  await key.fill('test-original')
  await click(page, '保存 AI 配置')
  await address.fill('https://api.deepseek.com/v1')
  assert.equal(await key.inputValue(), 'test-original')
  await address.fill('https://model.example/v1')
  assert.equal(await key.inputValue(), '')
  assert.ok(await page.getByRole('button', { name: '测试 LLM', exact: true }).isDisabled())
  assert.ok(await page.getByRole('button', { name: '测试 VLM 识图', exact: true }).isDisabled())
  await page.getByRole('alert').filter({ hasText: /密钥/ }).waitFor()
  assert.deepEqual(calls, [])
  await address.fill('https://model.example/v1?bad=true')
  await click(page, '保存 AI 配置')
  await page.getByRole('alert').filter({ hasText: /查询参数/ }).waitFor()
  await page.reload()
  assert.equal(await key.inputValue(), 'test-original')
  assert.equal(await address.inputValue(), 'https://api.deepseek.com')
})

test('MCP 嵌入面板没有外部 AI 入口或网络请求', { timeout: 45000 }, async t => {
  const browser = await chrome()
  t.after(() => browser.close())
  const fixture = await lab(browser, { mode: 'panel' })
  try {
    const { p, page, state } = fixture
    const requests = []
    page.on('request', r => requests.push(r.url()))
    await click(p, '交卷')
    await p.locator('.sync-consent input').uncheck()
    await click(p, '确认交卷')
    await p.getByRole('dialog').waitFor({ state: 'hidden' })
    const { attempt } = await state()
    assert.ok(attempt.submittedAt)
    for (const route of ['settings', 'protocol', 'home', 'library', 'import', 'import?tab=ai', 'results/' + attempt.id, 'wrongs', 'analysis', 'materials','tasks','records','atlas','cloud']) {
      await p.evaluate(hash => { location.hash = hash }, route)
      await p.locator('.app[data-page="' + route.split(/[/?]/)[0] + '"]').waitFor()
      assert.equal(await p.getByRole('button', { name: /配置直连 API|保存 AI 配置|测试 LLM|测试 VLM|AI 出题与识图|AI 一键批改|AI 重新批改|AI 点评订正|AI 错题诊断|AI 生成专项强化卷|AI 阶段学习总结|AI 视觉识图|AI 一键改编/ }).count(), 0, route)
      assert.equal(await p.getByLabel('API 密钥').count(), 0)
      assert.equal(await p.getByText('AI 出题与拍题',{exact:true}).count(),0)
      assert.equal(await p.getByLabel('出题要求或识图说明').count(),0)
      if (['materials','tasks','records','atlas','cloud'].includes(route)) await p.getByText('没有找到这条记录',{exact:true}).waitFor()
      if (route==='home') {
        await p.getByRole('button',{name:'搜索试卷',exact:true}).click()
        await p.getByRole('combobox',{name:'搜索试卷或快捷操作'}).fill('拍题')
        assert.equal(await p.getByRole('option').count(),0)
        await p.getByRole('button',{name:'关闭弹窗'}).click()
      }
    }
    assert.deepEqual(requests, [])
  } finally { await fixture.close() }
})

// Trigger the real React appearance controls, also while a modal owns focus.
async function inspect(page, name, results) {
  for (const palette of ['neutral', 'white', 'black']) {
    await page.locator('.swatches [data-swatch=' + palette + '] input').evaluate(el => el.click())
    await page.locator('html[data-palette=' + palette + ']').waitFor()
    for (const scheme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-scheme') !== scheme) {
        await page.locator('.theme-switch').evaluate(el => el.click())
      }
      await page.locator('html[data-scheme=' + scheme + ']').waitFor()
      for (const width of [1440, 1280, 1024, 760, 375]) {
        await page.setViewportSize({ width, height: width === 375 ? 812 : 900 })
        await page.mouse.move(1, 1)
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        const issues = await page.evaluate(visualChecks)
        const view = await page.evaluate(() => {
          const root = document.documentElement
          const clipped = [...document.querySelectorAll('dialog[open],.dialog-body,.review-save,.import-sheet .tabs')].filter(el =>
            el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => el.className + ' ' + el.scrollWidth + '>' + el.clientWidth)
          return [root.dataset.palette, root.dataset.scheme, innerWidth, ...clipped]
        })
        if (view.join() !== [palette, scheme, width].join()) issues.push(view.join())
        results.push({ name, palette, scheme, width, issues })
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

test('全链路 UI 对接 · 设置连通与备份隔离 → VLM 拍题导卷 → 旋转手写图 VLM 批改与订正点评 → 错题诊断与强化组卷 → 资料扫描 VLM 识图与改编', { timeout: 150000 }, async t => {
  const db = materialEnv()
  const browser = await chrome()
  const upstreamCalls = []
  const diagram = 'data:image/png;base64,' + (await sample('cache.png')).toString('base64')

  db.env.aiFetch = async (targetUrl, init) => {
    const body = JSON.parse(init.body)
    upstreamCalls.push({ url: String(targetUrl), auth: init.headers.Authorization, body })
    const userMsg = body.messages.find(m => m.role === 'user')?.content
    const text = Array.isArray(userMsg)
      ? userMsg.filter(p => p.type === 'text').map(p => p.text).join('\n')
      : String(userMsg ?? '')

    const jsonWanted = body.response_format?.type === 'json_object'
    if (jsonWanted && text.includes('modality')) {
      const modality = Array.isArray(userMsg) ? 'vlm' : 'llm'
      return Response.json({
        model: 'deepseek-flash',
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ ok: true, modality, color: 'red', summary: 'deepseek-flash 连通正常' }) } }],
      })
    }
    if (jsonWanted && text.includes('GradingResult')) {
      const attemptMatch = text.match(/attemptId="([^"]+)"/)
      const examMatch = text.match(/examId="([^"]+)"/)
      const subjMatch = text.match(/subjectId="([^"]+)"/)
      return Response.json({
        model: 'deepseek-flash',
        choices: [{
          message: {
            role: 'assistant',
            content: JSON.stringify({
              type: 'GradingResult',
              schemaVersion: 1,
              subjectId: subjMatch?.[1] ?? 'discrete-math',
              examId: examMatch?.[1] ?? 'ai-vlm-paper-1',
              attemptId: attemptMatch?.[1] ?? '',
              gradingId: 'ai-grade-1',
              advice: '握手定理掌握扎实，注意欧拉回路的连通性前提。',
              results: [
                { questionId: 'q1', score: 5, correctAnswer: 'B', explanation: '每条边贡献 2 度。', deductions: '', errorTypes: [], weakTags: [] },
                { questionId: 'q2', score: 6, correctAnswer: '连通且所有顶点度数为偶数', explanation: '手写推导清晰，漏写连通性前提扣 4 分。', deductions: '未声明图连通扣 4 分。', errorTypes: ['证明不严谨'], weakTags: ['欧拉回路'] },
              ],
            }),
          },
        }],
      })
    }
    if (jsonWanted && text.includes('exam.kind="专项强化"')) {
      return Response.json({
        model: 'deepseek-flash',
        choices: [{
          message: {
            role: 'assistant',
            content: JSON.stringify({
              type: 'QuestionSet',
              schemaVersion: 1,
              subject: { id: 'discrete-math', name: '离散数学' },
              chapter: { id: 'graphs-10', name: '第10章 图论' },
              section: { id: 'graphs-102', name: '10.2 图的术语' },
              exam: {
                id: 'ai-retry-euler-1',
                title: '欧拉回路连通性专项强化',
                kind: '专项强化',
                minutes: 15,
                questions: [
                  { id: 'rq1', type: 'short', points: 10, tags: ['欧拉回路'], prompt: '举出一个所有顶点度数均为偶数但不含欧拉回路的非连通无向图例子。', answer: '两个不相交的三角形 $K_3 \\cup K_3$。', rubric: '举出两个不相交偶度连通分量得满分。' },
                ],
              },
            }),
          },
        }],
      })
    }
    if (jsonWanted && text.includes('QuestionSet')) {
      return Response.json({
        model: 'deepseek-flash',
        choices: [{
          message: {
            role: 'assistant',
            content: JSON.stringify({
              type: 'QuestionSet',
              schemaVersion: 1,
              subject: { id: 'discrete-math', name: '离散数学' },
              chapter: { id: 'graphs-10', name: '第10章 图论' },
              section: { id: 'graphs-102', name: '10.2 图的术语' },
              exam: {
                id: 'ai-vlm-paper-1',
                title: 'VLM 识图导卷 · 握手定理与欧拉图',
                kind: '小节测验',
                minutes: 20,
                questions: [
                  { id: 'q1', type: 'single', points: 5, tags: ['握手定理'], prompt: '无向图中一条边对度数总和贡献多少？', options: [{ id: 'A', text: '$1$' }, { id: 'B', text: '$2$' }], answer: 'B', rubric: '选 B 得 5 分。' },
                  { id: 'q2', type: 'short', points: 10, tags: ['欧拉回路'], prompt: '简述有限无向图存在欧拉回路的充要条件。', answer: '非空连通图且每个顶点度数均为偶数。', rubric: '连通 4 分，全偶度 6 分。', media: [{ alt: '示意图', dataUrl: diagram }] },
                ],
              },
            }),
          },
        }],
      })
    }
    if (text.includes('逐行准确识别此文档页面')) {
      return Response.json({
        model: 'deepseek-flash',
        choices: [{ message: { role: 'assistant', content: '广度优先遍历（BFS）使用队列按层访问顶点，时间复杂度为 $O(|V|+|E|)$。' } }],
      })
    }
    if (text.includes('改编要求')) {
      return Response.json({
        model: 'deepseek-flash',
        choices: [{ message: { role: 'assistant', content: '已知无向连通图 $G=(V,E)$ 采用邻接表存储，请写出从源点 $s$ 出发的广度优先遍历队列操作步骤并分析时间复杂度。' } }],
      })
    }
    return Response.json({
      model: 'deepseek-flash',
      choices: [{ message: { role: 'assistant', content: '### AI 诊断报告\n\n核心问题在于忽略了**图的连通性**前提，建议重点复盘 $K_3 \\cup K_3$ 反例。' } }],
    })
  }

  const page = await site(browser, db)
  const matrix = []
  await page.emulateMedia({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 180)) })
  t.after(async () => { await browser.close(); db.close() })

  // 1. Settings AI config + LLM/VLM connectivity test + Backup secret isolation
  await page.goto(url + '/#settings')
  await page.getByRole('heading', { name: 'AI 模型对接' }).waitFor()
  const secretKey = 'sk-browser-secret-never-export-777'
  assert.equal(upstreamCalls.length, 0)
  await page.getByLabel('API 密钥').fill(secretKey)
  await click(page, '保存 AI 配置')
  await click(page, '测试 LLM')
  await page.getByText(/deepseek-flash 连通正常/).waitFor()
  await click(page, '测试 VLM 识图')
  await page.getByText(/VLM.*deepseek-flash 连通正常/).waitFor()
  assert.ok(upstreamCalls.some(c => Array.isArray(c.body.messages[1].content) && c.body.messages[1].content.some(p => p.type === 'image_url')))
  assert.equal(upstreamCalls[0].auth, 'Bearer ' + secretKey)
  await inspect(page, 'settings', matrix)

  const dl = page.waitForEvent('download')
  await click(page, '下载完整备份')
  const backup = await dl
  assert.match(backup.suggestedFilename(), /^StudyLoop-Backup-.*\.json$/)
  const backupPath = await backup.path()
  const backupRaw = await readFile(backupPath, 'utf8')
  assert.equal(JSON.parse(backupRaw).type, 'StudyLoopBackup')
  assert.equal(backupRaw.includes(secretKey), false, 'API key must NEVER leak into exported backup JSON')
  assert.ok(!JSON.stringify(await readWorkspace(page)).includes(secretKey))

  // 2. Import page: default tab keeps single file input; AI tab supports VLM photo-to-exam
  await page.goto(url + '/#import')
  assert.equal(await page.locator('input[type=file]').count(), 1, 'default text tab must keep single file input')
  await page.getByRole('button', { name: /AI 出题与识图/ }).click()
  const examPhoto = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 4400; c.height = 600
    c.getContext('2d').fillText('oversized photo', 55, 55)
    return c.toDataURL().split(',')[1]
  }), 'base64')
  await page.getByLabel('上传试卷或教材图片').setInputFiles([
    { name: 'exam-photo.png', mimeType: 'image/png', buffer: examPhoto },
    { name: 'stripe.avif', mimeType: 'image/avif', buffer: await sample('stripe.avif') },
  ])
  await page.getByText(/已附 2 张图/).waitFor()
  await page.getByLabel('出题要求或识图说明').fill('请识别图中图论试题并生成试卷')
  await click(page, 'AI 生成并预览')
  await page.getByRole('region', { name: '导入预览' }).waitFor()
  const photos = upstreamCalls.at(-1).body.messages[1].content.filter(p => p.type === 'image_url').map(p => p.image_url.url)
  assert.equal(photos.length, 2)
  const [importedPhoto, stripe] = photos
  assert.match(stripe, /^data:image\/(jpeg|png);base64,/)
  // The AVIF fixture is under both size limits. Only the format requires conversion.
  assert.ok(await page.evaluate(async src => {
    const image = new Image()
    image.src = src
    await image.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(image, 0, 0)
    return image.width === 96 && image.height === 64 &&
      ctx.getImageData(45, 20, 1, 1).data[0] < 30 && ctx.getImageData(45, 38, 1, 1).data[0] > 225
  }, stripe))
  assert.equal(await page.evaluate(async src => {
    const img = new Image()
    img.src = src
    await img.decode()
    return img.naturalWidth
  }, importedPhoto), 2200)
  await inspect(page, 'import', matrix)
  await click(page, '确认导入')

  // 3. Attempt with rotated handwritten photo -> VLM one-click grading -> AI correction review
  const row = page.locator('.paper-row').filter({ hasText: 'VLM 识图导卷 · 握手定理与欧拉图' })
  await row.getByRole('button', { name: '开始作答' }).click()
  await click(page, '进入答题')
  await page.getByRole('radio', { name: /B/ }).click()
  await page.getByRole('button', { name: /第 2 题/ }).click()
  await writeFormula(page)
  const ink = (await readWorkspace(page)).state.attempts.at(-1).answers.q2.ink
  assert.ok(ink.strokes.length > 0)
  await click(page, '键盘')
  // The off-centre mark distinguishes the 90° and 270° rotations.
  const landscapeBuf = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 120; c.height = 50
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 120, 50)
    ctx.fillStyle = '#111'; ctx.fillRect(10, 10, 100, 10)
    return Array.from(Uint8Array.from(atob(c.toDataURL('image/png').split(',')[1]), ch => ch.charCodeAt(0)))
  })
  await page.locator('input[type=file]').first().setInputFiles([90, 180, 270].map(angle =>
    ({ name: 'photo-' + angle + '.png', mimeType: 'image/png', buffer: Buffer.from(landscapeBuf) })))
  for (let i = 0; i < 3; i++) for (let j = 1; j <= i + 1; j++) {
    await page.getByRole('button', { name: '旋转图片' }).nth(i).click()
    await page.locator('.thumb').nth(i).locator('img[style*="rotate(' + j * 90 + 'deg)"]').waitFor()
  }
  await click(page, '交卷')
  await page.getByRole('dialog').getByRole('button', { name: '确认交卷' }).click()

  await page.goto(url + '/#results')
  await page.locator('.paper-row').filter({ hasText: 'VLM 识图导卷 · 握手定理与欧拉图' }).getByRole('button', { name: '前往批改' }).click()
  const beforeGradeCalls = upstreamCalls.length
  await page.getByRole('button', { name: 'AI 一键批改' }).waitFor()
  await inspect(page, 'ungraded', matrix)
  const original = await readWorkspace(page)
  const answer = original.state.attempts.at(-1).answers.q2
  assert.deepEqual(answer.images.map(i => i.rotation), [90, 180, 270, 0])
  assert.equal(answer.images[3].id, ink.imageId)
  await click(page, 'AI 一键批改')
  await page.getByText('握手定理掌握扎实，注意欧拉回路的连通性前提。').waitFor()
  const gradeCall = upstreamCalls.slice(beforeGradeCalls).find(c => Array.isArray(c.body.messages[1].content))
  assert.ok(gradeCall, 'Expected multimodal VLM grading call')
  const [questionImage, ...sent] = gradeCall.body.messages[1].content.filter(p => p.type === 'image_url').map(p => p.image_url.url)
  assert.ok(questionImage === diagram)
  assert.equal(sent.length, 4)
  for (const src of sent) assert.match(src, /^data:image\/(png|jpeg);base64,/)
  assert.deepEqual((await readWorkspace(page)).images, original.images)
  for (const ref of answer.images.slice(0, 3)) {
    assert.ok(original.images.find(i => i.id === ref.id).dataUrl === 'data:image/png;base64,' + Buffer.from(landscapeBuf).toString('base64'))
  }
  assert.ok(sent[3] === original.images.find(i => i.id === ink.imageId).dataUrl)
  const dims = await page.evaluate(async sources => Promise.all(sources.map(async src => {
    const img = new Image()
    img.src = src
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth; c.height = img.naturalHeight
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const data = ctx.getImageData(0, 0, c.width, c.height).data
    let dark = 0, x = 0, y = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] < 90) {
      dark++; x += i / 4 % c.width; y += Math.floor(i / 4 / c.width)
    }
    return [c.width, c.height, Math.floor(x / dark), Math.floor(y / dark), dark]
  })), sent)
  assert.deepEqual(dims.slice(0, 3).map(d => d.slice(0, 4)), [[50,120,34,59], [120,50,59,34], [50,120,14,59]])
  assert.ok(dims[3][4] > 100, 'InkPad image contains handwriting')
  await inspect(page, 'results', matrix)

  // Correction review on question 2
  await page.locator('tr').filter({ hasText: '第 2 题' }).getByRole('button', { name: '批改与订正' }).click()
  await page.getByLabel('我的订正过程').fill('充要条件是：G 是非空连通图，且所有顶点的度数都是偶数。')
  await click(page, 'AI 点评订正')
  await page.getByText(/核心问题在于忽略了/).waitFor()
  const reviewContent = upstreamCalls.at(-1).body.messages[1].content
  assert.ok(Array.isArray(reviewContent) && reviewContent.some(p => p.image_url?.url === diagram), 'Review includes original diagram')
  assert.match(await page.getByLabel('我的订正过程').inputValue(), /非空连通图/)
  await inspect(page, 'review', matrix)

  // 4. Wrong-book AI diagnosis & targeted retry exam + Analysis stage summary
  await page.goto(url + '/#wrongs')
  await click(page, 'AI 错题诊断')
  await page.getByText(/核心问题在于忽略了/).waitFor()
  await click(page, 'AI 生成专项强化卷')
  await page.getByRole('heading', { name: '欧拉回路连通性专项强化' }).waitFor()
  assert.ok(!(await readWorkspace(page)).state.papers.some(p => p.id === 'ai-retry-euler-1'), 'Preview must not save to the library')
  await page.getByText(/举出一个所有顶点度数均为偶数/).waitFor()
  await inspect(page, 'wrongs', matrix)
  await click(page, '保存并开始强化练习')
  await page.getByRole('button', { name: '进入答题' }).waitFor()
  assert.ok((await readWorkspace(page)).state.papers.some(p => p.id === 'ai-retry-euler-1'))
  await page.getByRole('dialog').getByRole('button', { name: '返回' }).click()

  await page.goto(url + '/#analysis')
  await click(page, 'AI 阶段学习总结')
  await page.getByText(/核心问题在于忽略了/).waitFor()
  await inspect(page, 'analysis', matrix)

  // 5. Materials scan VLM OCR & Citation AI adaptation
  await page.goto(url + '/#materials')
  await click(page, '上传资料')
  const pdf = await sample('scan-notes.pdf')
  const dialog = page.locator('dialog')
  await dialog.locator('input[type=file]').setInputFiles({ name: 'scan-notes.pdf', mimeType: 'application/pdf', buffer: pdf })
  await dialog.locator('.filename').waitFor()
  await page.getByLabel('资料名称', { exact: true }).fill('图论扫描讲义')
  await page.getByLabel('科目', { exact: true }).fill('离散数学')
  await click(page, '添加到资料库')
  await page.locator('.reader.loaded').waitFor({ timeout: 18000 })
  await click(page, '下一页')
  await page.locator('.scan-entry').filter({ hasText: '第 2 页 · 未识别' }).waitFor()
  await click(page, '参考出题')
  await dialog.locator('.reader.loaded canvas').waitFor()
  await click(page, 'AI 改编')
  await inspect(page, 'citation-image', matrix)
  await click(page, 'AI 一键改编')
  await page.getByRole('button', { name: 'AI 一键改编' }).waitFor()
  assert.ok(upstreamCalls.at(-1).body.messages[1].content.some(p => p.type === 'image_url'))
  await page.getByLabel(/手动摘录/).fill('广度优先遍历')
  assert.match(await page.getByLabel('改编后的完整题干').inputValue(), /广度优先遍历队列操作步骤/)
  assert.ok(await dialog.getByRole('button', { name: '保存试题草稿' }).isDisabled())
  await dialog.getByRole('checkbox', { name: /逐字核对/ }).check()
  assert.ok(await dialog.getByRole('button', { name: '保存试题草稿' }).isEnabled())
  await click(page, '关闭弹窗')
  await click(page, '扫描识别')
  await page.getByRole('button', { name: '下载本页识别包', exact: true }).waitFor()
  assert.equal(await dialog.locator('input[type=file]').count(), 1, 'ScanPage must preserve single file input')
  await inspect(page, 'scan', matrix)
  await click(page, 'AI 视觉识图')
  await dialog.getByRole('checkbox', { name: /我已对照/ }).waitFor()
  assert.ok(await dialog.getByRole('button', { name: '确认并加入索引' }).isDisabled())
  assert.match(await page.getByLabel('校对草稿', { exact: true }).inputValue(), /广度优先遍历/)
  await dialog.getByRole('checkbox', { name: /我已对照/ }).check()
  await click(page, '确认并加入索引')
  await page.getByRole('button', { name: '查看校对文字', exact: true }).waitFor()

  await click(page, '参考出题')
  await click(page, 'AI 改编')
  await inspect(page, 'citation', matrix)
  await click(page, 'AI 一键改编')
  await page.getByRole('button', { name: 'AI 一键改编' }).waitFor()
  assert.match(await page.getByLabel('改编后的完整题干').inputValue(), /广度优先遍历队列操作步骤/)
  await click(page, '保存试题草稿')
  await page.getByText('试题草稿 · 1').waitFor()

  assert.equal(matrix.length, 300)
  assert.deepEqual(matrix.filter(row => row.issues.length), [])
  t.diagnostic('visualChecks · 8 个页面/弹窗共 10 个状态 × 3 底色 × 2 明暗 × 5 宽度 = 300，零告警、零溢出')
  assert.deepEqual(errors, [])
})
