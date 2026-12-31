import test from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdir, readFile, stat } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8 } from 'fflate'

const artifacts = resolve('.test-results')
const dist = fileURLToPath(new URL('../dist', import.meta.url))
const local = process.env.STUDYLOOP_TEST_ORIGIN || 'http://127.0.0.1:4173'
const testUrl = local + '/'
let png
let dataUrl
const fileTypes = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf' }

const firstSet = {
  type: 'QuestionSet', schemaVersion: 1,
  subject: { id: 'test-discrete-math', name: '离散数学（验收）' },
  chapter: { id: 'check-counting', name: '验收章 · 递推与证明' },
  section: { id: 'check-section', name: '验收小节' },
  exam: { id: 'acceptance-1', title: '闭环验收卷', minutes: 15, demo: false, questions: [
    { id: 'qa', type: 'single', points: 5, tags: ['递推关系'], prompt: '设 $a_0=1$，$a_n=2a_{n-1}$。$a_3$ 等于多少？',
      options: [{ id:'A', text:'$6$' }, { id:'B', text:'$8$' }, { id:'C', text:'$10$' }], answer: 'B', rubric:'选 B 得 5 分。' },
    { id: 'qb', type: 'calculation', points: 10, tags: ['生成函数'], prompt: '求 $(1+x)^4$ 的 $x^2$ 项系数。\n\n$$\n(1+x)^4=\\sum_{k=0}^4\\binom{4}{k}x^k\n$$', answer: '$6$' },
    { id: 'qc', type: 'proof', points: 10, tags: ['握手定理'], prompt: '证明有限无向图的奇度顶点个数为偶数。已知握手定理 $\\sum\\deg(v)=2|E|$。' },
    { id: 'qd', type: 'composite', points: 10, tags: ['综合计算'], prompt: '两次求幂，分别写出过程。', parts: [
      { id:'a', prompt:'求 $2^3$。', points:4 }, { id:'b', prompt:'求 $3^2$。', points:6 },
    ] },
  ] },
}
const secondMarkdown = [
  '# 数据结构术语测验', '科目: 数据结构（验收）', '科目ID: test-structures', '章节: 线性结构',
  '章节ID: test-linear', '小节: 栈', '小节ID: test-stack', '试卷ID: acceptance-2', '',
  '## q1 | trueFalse | 5 | 基础', '标签: 栈', '', '栈遵循后进先出（LIFO）。', '',
  '### 参考答案', 'A',
].join('\n')

async function executablePath() {
  const paths = [process.env.STUDYLOOP_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean)
  for (const path of paths) { try { await access(path); return path } catch { /* try next browser */ } }
  return undefined
}

async function wire(context, intercept) {
  if (!intercept) return
  await context.route(testUrl + '**', async route => {
    const url = new URL(route.request().url())
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    try {
      const body = await readFile(resolve(dist, '.' + path))
      await route.fulfill({ status: 200, contentType: fileTypes[extname(path)] ?? 'application/octet-stream', body })
    } catch { await route.fulfill({ status: 404, body: 'Missing resource' }) }
  })
}

const click = (page, name) => page.getByRole('button', { name, exact:true }).click()
async function nav(page, path) { await page.goto(testUrl + '#' + path) }
async function getDownload(page, name, filename) {
  const event = page.waitForEvent('download')
  await click(page, name)
  await (await event).saveAs(resolve(artifacts, filename))
  return readFile(resolve(artifacts, filename))
}
async function makeSubject(page, name) {
  await nav(page, 'library')
  await click(page, '新建科目')
  await page.getByLabel('名称', { exact:true }).fill(name)
  await click(page, '保存')
  await page.locator('button.folder').and(page.getByRole('button', { name, exact:true })).waitFor()
}
async function install(page, text, file) {
  await nav(page, 'import')
  if (file) await page.locator('input[type=file]').setInputFiles({ name:file, mimeType: file.endsWith('.md') ? 'text/markdown' : 'application/json', buffer:Buffer.from(text) })
  else await page.getByLabel('试卷内容').fill(text)
  await click(page, '校验并预览')
  await page.getByRole('region', { name:'导入预览' }).waitFor()
  await click(page, '确认导入')
}
async function start(page, title, mode) {
  const paper = page.locator('.paper-row').filter({ hasText:title })
  await paper.getByRole('button', { name:'开始作答' }).click()
  if (mode) await page.getByRole('radio', { name: new RegExp(mode) }).check()
  await click(page, '进入答题')
  // The dialog heading also has the paper title until the initial write commits.
  const sheet = page.getByRole('region', { name:'试卷作答' })
  await sheet.getByRole('heading', { name:title, exact:true }).waitFor()
  await click(page,'键盘')
  assert.equal(await sheet.getByRole('button',{name:'键盘',exact:true}).getAttribute('aria-pressed'),'true')
}
async function submit(page) {
  await click(page, '交卷')
  await click(page, '确认交卷')
  await page.getByRole('heading', { name:'导出答卷', exact:true }).waitFor()
}

test('StudyLoop 浏览器验收：导题、答卷、批改、订正、跨科目导出与恢复', { timeout:100000 }, async t => {
  await mkdir(artifacts, { recursive:true })
  const browser = await chromium.launch({ headless:true, executablePath:await executablePath(), downloadsPath:resolve(artifacts,'raw-downloads'), timeout:20000 })
  t.after(() => browser.close())
  const opts = { viewport:{ width:1440, height:1000 }, acceptDownloads:true, permissions:['clipboard-read','clipboard-write'] }
  const context = await browser.newContext(opts)
  const page = await context.newPage()
  const intercept = !process.env.STUDYLOOP_TEST_ORIGIN
  const events = []
  const capture = p => p.on('pageerror', error => events.push(error.message))
  capture(page)
  // Default to the build under test, never an unrelated loopback server.
  await wire(context, intercept)
  await page.goto(testUrl)
  await page.getByRole('heading', { name:'学习仪表盘' }).waitFor()
  dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 220
    canvas.height = 140
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fbfcfe'
    ctx.fillRect(0,0,220,140)
    ctx.fillStyle = '#20304c'
    ctx.font = '18px sans-serif'
    ctx.fillText('C(4,2) = 6', 28, 45)
    return canvas.toDataURL('image/png')
  })
  png = Buffer.from(dataUrl.split(',')[1], 'base64')
  page.setDefaultTimeout(8000)
  await t.test('首页为空统计，首屏与手机布局可访问', async () => {
    assert.equal(await page.getByText('暂无成绩记录', { exact:true }).count(), 1)
    await page.screenshot({ path:resolve(artifacts,'dashboard.png'), fullPage:true })
    await page.setViewportSize({ width:390, height:844 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await click(page, '打开侧栏')
    await page.getByRole('navigation', { name:'主要导航' }).getByRole('link', { name:'题库', exact:true }).click()
    await page.getByRole('heading', { name:'科目与试卷', exact:true }).waitFor()
    await page.setViewportSize({ width:1440, height:1000 })
  })
  let attemptId
  let submission
  await t.test('创建离散数学科目，校验与导入试卷，验证公式与防重复导入', async () => {
    await makeSubject(page, firstSet.subject.name)
    firstSet.subject.id = (await page.evaluate(async name => {
      const open = indexedDB.open('StudyLoop', 1)
      const database = await new Promise(resolve => open.onsuccess = () => resolve(open.result))
      const get = database.transaction('state').objectStore('state').get('workspace')
      return new Promise(resolve => get.onsuccess = () => resolve(get.result.subjects.find(s => s.name === name).id))
    }, firstSet.subject.name))
    await install(page, JSON.stringify(firstSet))
    await page.locator('.paper-row').filter({ hasText:firstSet.exam.title }).waitFor()
    await nav(page, 'import')
    await page.getByLabel('试卷内容').fill(JSON.stringify(firstSet))
    await click(page, '校验并预览')
    await page.getByRole('alert').filter({ hasText:'试卷 ID acceptance-1 已存在' }).waitFor()
    await nav(page, 'library/' + firstSet.subject.id)
    await start(page, firstSet.exam.title)
    assert.ok(await page.locator('.choice .katex').count())
    attemptId = page.url().split('/').at(-1)
  })
  await t.test('选择与快捷键、主观题公式预览、图片上传及刷新恢复', async () => {
    await page.locator('.choice').nth(0).click()
    await page.keyboard.press('b')
    await page.waitForFunction(() => document.querySelectorAll('.choice')[1]?.getAttribute('aria-checked') === 'true')
    await click(page, '标记待检查')
    await click(page, '下一题')
    await page.getByLabel('我的答案', { exact:true }).fill('依据二项式系数，$[x^2](1+x)^4=\\binom{4}{2}=6$。')
    await click(page, '公式预览')
    assert.ok(await page.locator('.editor-preview .katex').count())
    await click(page, '继续编辑')
    await page.getByLabel('上传手写图片', { exact:true }).setInputFiles({ name:'calculation.png', mimeType:'image/png', buffer:png })
    await page.getByAltText('calculation.png', { exact:true }).waitFor()
    await click(page, '旋转图片')
    await click(page, '下一题')
    await page.getByLabel('我的答案', { exact:true }).fill('度数和为偶数。')
    await click(page, '下一题')
    await page.getByLabel('小问 a 答案', { exact:true }).fill('$8$')
    await page.getByLabel('小问 b 答案', { exact:true }).fill('$7$')
    await page.getByText('已自动保存', { exact:true }).waitFor()
    await page.reload()
    await page.getByLabel('小问 b 答案', { exact:true }).waitFor()
    assert.equal(await page.getByLabel('小问 b 答案', { exact:true }).inputValue(), '$7$')
    await page.getByRole('button', { name:/第 2 题，已作答/ }).click()
    await page.getByAltText('calculation.png', { exact:true }).waitFor()
    assert.ok((await page.getByLabel('我的答案', { exact:true }).inputValue()).includes('binom'))
    assert.ok((await page.getByAltText('calculation.png', { exact:true }).getAttribute('style')).includes('90'))
    await page.getByRole('button', { name:/第 1 题，标记待检查/ }).click()
    assert.equal(await page.locator('.choice').nth(1).getAttribute('aria-checked'), 'true')
  })
  await t.test('交卷并检查 JSON、Markdown、ZIP、PDF 与剪贴板', async () => {
    await submit(page)
    submission = JSON.parse(await getDownload(page, 'JSON', 'submission.json'))
    assert.equal(submission.attemptId, attemptId)
    assert.equal(submission.maxScore, 35)
    assert.equal(submission.set.exam.questions[0].options.length, 3)
    assert.equal(submission.set.exam.questions[0].rubric, '选 B 得 5 分。')
    assert.equal(submission.answers[1].images[0].dataUrl, dataUrl)
    assert.equal(submission.answers[1].images[0].rotation, 90)
    assert.equal(submission.answers[3].parts[0].id,'a')
    assert.ok(submission.gradingPrompt.includes('检查过程和结果'))
    const markdown = (await getDownload(page, 'Markdown', 'submission.md')).toString()
    assert.ok(markdown.includes(dataUrl) && markdown.includes('小问 b（6 分）'))
    const zip = unzipSync(await getDownload(page, 'ZIP', 'submission.zip'))
    assert.equal(strFromU8(zip['answer-submission.json']).includes(attemptId), true)
    assert.deepEqual(Buffer.from(zip[submission.answers[1].images[0].path]), png)
    await click(page, '复制答卷与批改提示词')
    await page.getByRole('status').filter({ hasText:'请同时上传 PDF 或 ZIP' }).waitFor()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    assert.ok(copied.includes(attemptId) && copied.includes('calculation.png'))
    await click(page, 'PDF')
    await page.getByRole('button', { name:'打印 / 保存 PDF' }).waitFor()
    await page.getByAltText('calculation.png', { exact:true }).waitFor()
    await page.emulateMedia({ media:'print' })
    await page.pdf({ path:resolve(artifacts,'submission.pdf'), preferCSSPageSize:true, printBackground:true })
    await page.emulateMedia({ media:'screen' })
    assert.ok((await stat(resolve(artifacts,'submission.pdf'))).size > 10000)
    const pdf = await readFile(resolve(artifacts,'submission.pdf'))
    assert.match(pdf.toString('latin1'), /\/Subtype\s*\/Image/)
  })
  let grade
  await t.test('拒绝缺题及超分，批改计分，订正并保留原答卷', async () => {
    grade = { type:'GradingResult', schemaVersion:1, subjectId:firstSet.subject.id, examId:firstSet.exam.id, attemptId, gradingId:'acceptance-grade-1', advice:'补上奇数项个数的奇偶性分析。', results:[
      { questionId:'qa', score:5, correctAnswer:'B' },
      { questionId:'qb', score:10, correctAnswer:'$6$' },
      { questionId:'qc', score:4, correctAnswer:'奇度项个数必须为偶数。', explanation:'偶度项之和为偶数，奇度项的和也为偶数。', deductions:'少了关键的奇偶性论证。', errorTypes:['证明不严谨'], weakTags:['握手定理'] },
      { questionId:'qd', score:4, parts:[{ id:'a',score:4 },{ id:'b',score:0 }], correctAnswer:'8；9', errorTypes:['计算错误'] },
    ] }
    await nav(page, 'results/' + attemptId + '?tab=import')
    const input = page.getByLabel('批改结果 JSON')
    await input.fill(JSON.stringify({ ...grade, results:grade.results.slice(1) }))
    await click(page, '校验批改结果')
    await page.getByRole('alert').filter({ hasText:'缺少题目' }).waitFor()
    await input.fill(JSON.stringify({ ...grade, results:grade.results.map((r,i) => i ? r : { ...r, score:6 }) }))
    await click(page, '校验批改结果')
    await page.getByRole('alert').filter({ hasText:'超过满分' }).waitFor()
    await input.fill(JSON.stringify(grade))
    await click(page, '校验批改结果')
    await click(page, '确认保存批改')
    await page.getByText('23 / 35 分', { exact:false }).first().waitFor()
    await nav(page, 'wrongs')
    await page.locator('.book-sitting[data-attempt="'+attemptId+'"] .book-trigger[aria-expanded=true]').waitFor()
    assert.equal(await page.locator('.book-question').count(), 2)
    const proof = page.locator('.paper-row').filter({ hasText:'第 3 题' })
    await proof.getByRole('button', { name:'查看订正' }).click()
    assert.ok(await page.getByText('度数和为偶数。', { exact:true }).count())
    await page.getByLabel('我的订正过程', { exact:true }).fill('度数和为偶数，减去偶数度的和后，剩下偶数个奇数。')
    await page.getByLabel('心得与错误总结', { exact:true }).fill('补齐从度数和到奇度点个数的推理。')
    await page.getByLabel('上传订正图片', { exact:true }).setInputFiles({ name:'correction.png', mimeType:'image/png', buffer:png })
    await page.getByAltText('correction.png').waitFor()
    await page.getByLabel('订正状态', { exact:true }).selectOption('已订正')
    await click(page, '保存订正')
    await page.getByText('订正历史 · 1 个版本', { exact:true }).waitFor()
    assert.ok(await page.getByText('度数和为偶数。', { exact:true }).count())
    await click(page, '重新练习')
    assert.equal(await page.getByLabel('我的答案', { exact:true }).inputValue(),'')
    assert.equal(await page.getByText('奇度项个数必须为偶数。', { exact:true }).count(),0)
  })
  let backup
  await t.test('第二科目与 Markdown 导入、考试、批量导出、备份', async () => {
    await makeSubject(page, '数据结构（验收）')
    const subjectId = await page.evaluate(async () => {
      const open = indexedDB.open('StudyLoop', 1)
      const database = await new Promise(resolve => open.onsuccess = () => resolve(open.result))
      const get = database.transaction('state').objectStore('state').get('workspace')
      return new Promise(resolve => get.onsuccess = () => resolve(get.result.subjects.find(s => s.name === '数据结构（验收）').id))
    })
    await install(page, secondMarkdown.replace('test-structures',subjectId), 'second.md')
    await start(page, '数据结构术语测验', '考试模式')
    assert.ok(await page.getByText('考试模式', { exact:false }).count())
    await page.locator('.choice').nth(0).click()
    await page.getByText('已自动保存', { exact:true }).waitFor()
    await submit(page)
    await nav(page, 'batch')
    await click(page, '全选当前结果')
    const batch = JSON.parse(await getDownload(page, '下载 JSON','batch.json'))
    assert.ok(batch.records.some(r => r.subject.name === '离散数学（验收）'))
    assert.ok(batch.records.some(r => r.subject.name === '数据结构（验收）'))
    assert.ok(batch.records.some(r => r.corrections.some(c => c.images[0]?.dataUrl === dataUrl)))
    await page.getByRole('radio', { name:/统计模式/ }).check()
    const stats = JSON.parse(await getDownload(page, '下载 JSON','stats.json'))
    assert.equal(stats.records, undefined)
    assert.ok(stats.statistics.graded >= 4)
    await nav(page, 'settings')
    backup = await getDownload(page, '下载完整备份','backup.json')
    assert.equal(JSON.parse(backup).images.length,2)
  })
  await t.test('空白浏览器恢复、核对原答案/图片/订正历史，切换主题', async () => {
    const clean = await browser.newContext(opts)
    await wire(clean, intercept)
    const restored = await clean.newPage()
    capture(restored)
    await nav(restored, 'settings')
    await restored.getByLabel('选择备份文件', { exact:true }).setInputFiles({ name:'backup.json', mimeType:'application/json', buffer:backup })
    await restored.getByRole('region', { name:'备份恢复预览' }).waitFor()
    await click(restored, '确认恢复')
    await restored.getByRole('status').filter({ hasText:'备份恢复成功' }).waitFor()
    await nav(restored, 'results/' + attemptId)
    await restored.getByText('23 / 35 分', { exact:false }).first().waitFor()
    await nav(restored, 'review/' + attemptId + '/qc')
    await restored.getByText('度数和为偶数。', { exact:true }).waitFor()
    await restored.getByText('订正历史 · 1 个版本', { exact:true }).waitFor()
    await restored.getByAltText('correction.png', { exact:true }).first().waitFor()
    await nav(restored, 'attempt/' + attemptId)
    await restored.getByRole('button', { name:/第 2 题，已批改/ }).click()
    await restored.getByAltText('calculation.png', { exact:true }).waitFor()
    await nav(restored, 'settings')
    await restored.getByRole('radio', { name:'深色模式', exact:true }).check()
    await restored.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
    await restored.reload()
    await restored.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
    await clean.close()
  })
  await t.test('三种 AI 协议的 JSON Schema 可下载', async () => {
    await nav(page, 'protocol')
    for (const type of ['QuestionSet', 'AnswerSubmission', 'GradingResult']) {
      await click(page, type)
      const schema = JSON.parse(await getDownload(page, '下载 JSON Schema', type + '-schema-v1.json'))
      assert.equal(schema.properties.type.const, type)
      assert.equal(schema.properties.schemaVersion.const, 1)
    }
  })
  assert.deepEqual(events, [])
  t.diagnostic(intercept ? 'Chromium 直接读取已构建静态资源（通过浏览器测试拦截注入）。' : 'Chromium 通过真实本地 HTTP 服务完成验收。')
})

