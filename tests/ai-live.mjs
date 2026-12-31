// Opt in by setting STUDYLOOP_LIVE_CONFIG to a private JSON file outside the repo.
// The real key stays in the Worker environment. No traces, snapshots or payload logs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chrome, database, site, url, click } from './v3-fixture.mjs'
import { loadModule, readWorkspace, writeFormula } from './ai-fixture.mjs'

const configPath = process.env.STUDYLOOP_LIVE_CONFIG

test('DeepSeek 实网 · LLM 出题、VLM 导卷与手写批改', { skip: !configPath, timeout: 440000 }, async t => {
  const { apiKey, baseUrl } = JSON.parse((await readFile(configPath, 'utf8')).replace(/^\uFEFF/, ''))
  assert.ok(apiKey && /^https:\/\/api\.deepseek\.com(\/v1)?\/?$/.test(baseUrl))
  const { checkGrade, questionSetSchema, snapshotOf } = await loadModule(t, 'src/model.ts')
  const db = database()
  t.after(db.close)
  const browser = await chrome()
  t.after(() => browser.close())
  const page = await site(browser, db)
  db.env.DEEPSEEK_API_KEY = apiKey
  db.env.DEEPSEEK_BASE_URL = baseUrl
  const calls = []
  db.env.aiFetch = async (target, init) => {
    const body = JSON.parse(init.body)
    const images = body.messages.flatMap(m => Array.isArray(m.content) ? m.content.filter(p => p.type === 'image_url') : [])
    if (!/^https:\/\/api\.deepseek\.com(\/v1)?\/chat\/completions$/.test(target) || body.model !== 'deepseek-flash' ||
      calls.length >= 3 || init.redirect !== 'error' || images.some(p => !/^data:image\/(png|jpeg);base64,/.test(p.image_url.url))) {
      throw Error('不符合实网验收参数。')
    }
    calls.push(images.length)
    const started = performance.now()
    const response = await fetch(target, init)
    await response.clone().arrayBuffer()
    t.diagnostic('deepseek-flash #' + calls.length + ' HTTP ' + response.status + ' images=' + images.length + ' ' + Math.round(performance.now() - started) + ' ms')
    return response
  }

  const run = async (button, done) => {
    const r = page.waitForResponse(r => r.url() === url + '/api/studyloop/ai' &&
      r.request().postDataJSON().action === 'chat', { timeout: 130000 })
    await click(page, button)
    const response = await r
    assert.equal(response.status(), 200)
    const reply = await response.json()
    assert.ok(reply.model.startsWith('deepseek-flash'))
    assert.ok(!JSON.stringify(reply).includes(apiKey))
    await done.waitFor()
  }
  async function generate(image) {
    await page.goto(url + '/#import')
    await click(page, 'AI 出题与识图')
    await page.getByLabel(/目标题数/).fill('1')
    if (image) {
      await page.getByLabel('上传试卷或教材图片').setInputFiles({ name: 'paper.png', mimeType: 'image/png', buffer: image })
      await page.getByText(/已附 1 张图/).waitFor()
    }
    await page.getByLabel('出题要求或识图说明').fill(image
      ? '仅提取图片中的一道计算题，题型 calculation，不分小问，保留原数字与运算符，正确结果即得满分。科目、章节、小节 ID 分别使用 live-img、live-img-ch、live-img-sec。'
      : '只出一道关于正方形面积的计算题，给定边长为 7 厘米。科目、章节、小节 ID 分别使用 live-txt、live-txt-ch、live-txt-sec。')
    await run('AI 生成并预览', page.getByRole('region', { name: '导入预览' }))
    await click(page, '确认导入')
    await page.waitForURL(/#library\//)
    const { state } = await readWorkspace(page)
    const set = questionSetSchema.parse(snapshotOf(state, state.papers.at(-1)))
    assert.equal(set.exam.questions.length, 1)
    const q = set.exam.questions[0]
    assert.match(q.prompt, image ? /2.*3.*6/s : /7/)
    assert.match(q.answer, image ? /12/ : /49/)
    t.diagnostic((image ? 'VLM' : 'LLM') + ' QuestionSet 校验和数值核对通过')
    return set
  }

  await generate()
  const photo = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1024; c.height = 320
    const ctx = c.getContext('2d')
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, c.width, c.height)
    ctx.fillStyle = 'black'; ctx.font = '52px sans-serif'
    ctx.fillText('计算题（10 分）', 52, 85)
    ctx.font = '72px sans-serif'
    ctx.fillText('2 × 3 + 6 = ?', 120, 226)
    return c.toDataURL().split(',')[1]
  })
  const set = await generate(Buffer.from(photo, 'base64'))
  await page.locator('.paper-row').filter({ hasText: set.exam.title }).getByRole('button', { name: '开始作答' }).click()
  await click(page, '进入答题')
  await writeFormula(page)
  await click(page, '交卷')
  await click(page, '确认交卷')
  await page.goto(url + '/#results')
  await page.locator('.paper-row').filter({ hasText: set.exam.title }).getByRole('button', { name: '前往批改' }).click()
  await run('AI 一键批改', page.getByRole('button', { name: 'AI 重新批改' }))
  assert.deepEqual(calls, [0, 1, 1])
  const { state } = await readWorkspace(page)
  const grade = state.grades.at(-1)
  const checked = checkGrade({ ...state, grades: state.grades.slice(0, -1) }, grade)
  assert.equal(checked.max, 10)
  assert.equal(checked.total, checked.max)
  t.diagnostic('VLM InkPad 手写公式 checkGrade 通过 ' + checked.total + '/' + checked.max)
})
