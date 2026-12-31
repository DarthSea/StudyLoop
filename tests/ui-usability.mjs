// Run against freshly built assets. BEFORE is only for recording the original UI.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { chrome, site, url, data } from './v3-fixture.mjs'
import { materialEnv } from './material-env.mjs'
import { readWorkspace } from './ai-fixture.mjs'

const before = process.argv.includes('--before')
const root = '.test-results/ui-usability'
const phase = before ? 'before' : 'after'
const dir = root + '/' + phase
if (before && existsSync(dir + '/metrics.json')) throw Error('已有原始基线。请在原版本的独立目录中取证。')
await mkdir(dir, { recursive:true })
const browser = await chrome()
const db = materialEnv()
const errors = [], counts = {}, shots = [], layouts = []
let step
try {
  db.env.aiFetch = async () => { errors.push('unexpected AI call'); return Response.json({}, {status:400}) }
  const p = await site(browser, db)
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 100)) })
  p.on('pageerror', e => errors.push(e.message))
  await p.emulateMedia({ reducedMotion:'reduce', colorScheme:'light' })
  const btn = name => p.getByRole('button', { name, exact:true })
  const begin = name => { step = counts[name] = { click:0, input:0, confirm:0 } }
  async function act(target, op='click', value) {
    const el = typeof target === 'string' ? btn(target) : target
    if (op === 'click' || op === 'confirm') await el.click()
    else if (op === 'back') await p.goBack()
    else await el[op](value)
    if (step) step[op==='confirm' ? op : ['click','back'].includes(op) ? 'click' : 'input']++
  }
  const shot = async (id, target) => {
    const el = typeof target === 'string' ? p.locator(target).first() : target
    if (!before) {
      await p.mouse.move(3,2)
      await p.locator('.study-feedback .u435-t').first().waitFor({state:'hidden',timeout:10000})
    }
    for (const width of [1280,375]) {
      await p.setViewportSize({width,height:width===375?812:900})
      await el.waitFor()
      await p.evaluate(async () => { await document.fonts.ready })
      if (before) await el.evaluate(n => { n.scrollIntoView({block:'start',behavior:'instant'}); window.scrollBy(0,-90) })
      else if (['graded-home','preview'].includes(id)) await el.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}))
      else if (await p.locator('dialog[open]').count()) await p.locator('dialog[open] .modal-body').evaluateAll(items=>items.forEach(el=>el.scrollTop=0))
      else await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
      await p.waitForTimeout(180)
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (overflow > 1) errors.push(id+' '+width+' overflow '+overflow)
      if (!before) {
        const layout = await p.evaluate(() => {
          const top = selector=>document.querySelector(selector)?.getBoundingClientRect().top
          return {
            scrollY, title:top('main h1'), bar:document.querySelector('.topbar').getBoundingClientRect().bottom,
            generateBottom:document.querySelector('.ai-compose + .actions button, .ai-compose ~ .actions button')?.getBoundingClientRect().bottom,
            metrics:top('.metric-grid'), filters:document.querySelectorAll('.analysis-filter select').length
          }
        })
        layouts.push({id,width,...layout})
        if (['home','ai','results','analysis'].includes(id)) assert.ok(layout.title>=layout.bar,id+' heading behind header')
        if (id==='ai') assert.ok(layout.generateBottom <= (width===375 ? 812 : 900), 'generate outside initial viewport: '+layout.generateBottom)
        if (id==='analysis' && width===375) assert.ok(layout.filters===9 && layout.metrics<550)
      }
      const file = id+'-'+width+'.png'
      await p.screenshot({path:dir+'/'+file,animations:'disabled'})
      shots.push(file)
    }
    await p.setViewportSize({width:1280,height:900})
    console.log(phase, id)
  }
  await p.goto(url+'/#home')
  await shot('home','main h1')
  begin('home-ai')
  if (before) { await act('导入试卷'); await act('AI 出题与识图') }
  else await act(p.locator('main').getByRole('button',{name:'AI 出题与拍题'}))
  const prompt = p.getByLabel('出题要求或识图说明')
  await prompt.waitFor()
  const subject = p.getByLabel(/所属科目/)
  const photo = {name:'graph.png',mimeType:'image/png',buffer:await readFile(new URL('fixtures/cache.png',import.meta.url))}
  const draft = async () => {
    await act(prompt,'fill','图论基础，包含握手定理')
    if (!before) await p.locator('.ai-options summary').click()
    assert.ok(await subject.locator('option').count() > 1)
    await act(subject,'selectOption',{index:1})
    if (!before) await p.locator('.ai-options summary').click()
    await act(p.getByLabel('上传试卷或教材图片'),'setInputFiles',photo)
    await p.getByText(/已附 1 张图/).waitFor()
  }
  step = null
  await draft()
  await shot('ai', '.import-sheet')
  begin('configure-and-resume')
  await act('先去设置 API 密钥')
  await shot('configuration',p.getByRole('region',{name:'AI 模型对接'}))
  await act(p.getByLabel('API 密钥',{exact:true}),'fill','mock-ui-only')
  await act('保存 AI 配置','confirm')
  if (before) {
    await act(null,'back')
    await act('AI 出题与识图')
    assert.equal(await prompt.inputValue(),'')
    await draft()
  }
  assert.equal(await prompt.inputValue(),'图论基础，包含握手定理')
  await p.getByText(/已附 1 张图/).waitFor()
  if (await subject.locator('option').count()>1) assert.ok(await subject.inputValue())
  step = null
  await act('粘贴或上传')
  await act(p.getByLabel('试卷内容'),'fill',JSON.stringify(data))
  await act('校验并预览')
  const preview = p.getByRole('region',{name:'导入预览'})
  await preview.waitFor()
  if (!before) {
    await p.waitForFunction(()=>document.activeElement?.classList.contains('import-preview'))
    assert.ok(await preview.evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.topbar').getBoundingClientRect().bottom))
  }
  await shot('preview',preview)
  assert.equal((await readWorkspace(p)).state.papers.filter(x=>x.id===data.exam.id).length,0)
  begin('preview-to-attempt')
  if (before) {
    await act('确认导入','confirm')
    await act(p.locator('.paper-row').filter({hasText:data.exam.title}).getByRole('button',{name:'开始作答'}))
  } else await act('确认导入并开始作答','confirm')
  await shot('start',p.getByRole('dialog'))
  assert.equal((await readWorkspace(p)).state.attempts.filter(x=>x.examId===data.exam.id).length,0)
  await act('进入答题','confirm')
  await btn('交卷').waitFor()
  step = null
  await p.getByRole('radio',{name:/A/}).click()
  await act('交卷')
  await act('确认交卷')
  await p.getByRole('dialog').waitFor({state:'hidden'})
  await btn('返回成绩与批改').waitFor()
  await shot('submitted','main')
  begin('submitted-to-grade-import')
  if (before) await act('导入批改')
  else await act('前往批改')
  await p.getByLabel('批改结果 JSON').waitFor()
  step = null
  await act('查看原答卷')
  begin('submitted-to-manual')
  await act('手动批改')
  step = null
  await act('保存评分版本')
  await shot('results','.score-banner')
  begin('grade-to-review')
  if (before) await act(btn('批改与订正').first())
  else await act('订正失分题')
  await shot('review','.review-desk')
  step = null
  await p.goto(url+'/#home')
  const row = p.locator('.shelf-row').filter({hasText:data.exam.title})
  await shot('graded-home',row)
  begin('graded-home-to-score')
  if (before) {
    await act(row)
    await act('返回')
    await act(p.locator('.paper-row').filter({hasText:data.exam.title}).getByRole('button',{name:'查看成绩'}))
  } else await act(row)
  await p.locator('.score-banner').waitFor()
  step = null
  for(const route of ['library','wrongs','analysis','tasks','records','materials','atlas']){
    await p.goto(url+'/#'+route)
    await p.locator('[data-page="'+route+'"] main').waitFor()
    await p.waitForTimeout(400)
    await shot(route,'main')
  }
  await writeFile(dir+'/metrics.json',JSON.stringify({counts,shots,errors,layouts},null,2))
  console.log(counts, errors)
  if (!before) assert.deepEqual(errors,[])
} finally {
  await browser.close()
  db.close()
}
