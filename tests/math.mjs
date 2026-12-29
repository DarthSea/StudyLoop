import test from 'node:test'
import assert from 'node:assert/strict'
import { chrome, click, data, database, saveSet, site, waitText } from './v3-fixture.mjs'

test('切题后保留多行公式、未完成的输入和原答卷路径', {timeout:40000}, async t => {
  const db = database()
  t.after(db.close)
  const browser = await chrome()
  t.after(() => browser.close())
  const page = await site(browser, db)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  const paper = structuredClone(data)
  paper.exam.questions.push(
    { id:'six', type:'single', points:1, prompt:'选择一项', options:[{id:'A', text:'甲'}, {id:'B', text:'乙'}] },
    { id:'seven', type:'composite', points:2,
      prompt:'边权表如下。\n$$\\begin{array}{c|rr}\n\\text{边}&XY&YZ\\\\\\hline\nw&2&3\n\\end{array}$$\n请依表计算。',
      parts:[{id:'a', points:2, prompt:'走过这两条边的总路程是多少？'}] },
    { id:'eight', type:'short', points:1,
      prompt:'$$D=\\begin{pmatrix}0&2\\\\2&0\\end{pmatrix}$$\n测试非法公式 $\\frac{1}{$ 后的正文。' },
  )
  const imported = await saveSet(db, paper)
  assert.equal(imported.isError, false)
  await page.goto(imported.structuredContent.url)
  await click(page, '进入答题')
  await page.getByRole('button', {name:/第 6 题，/}).click()
  await page.locator('.choice').first().click()
  await click(page, '下一题')
  const material = page.getByRole('region', {name:'题干与材料'})
  await material.locator('.katex .mtable').waitFor()
  assert.match(await material.innerText(), /请依表计算/)
  assert.equal(await material.locator('.katex-error').count(), 0)
  await click(page, '键盘')
  const field = page.getByLabel('小问 a 答案', {exact:true})
  await field.fill('2 + 3 = 5')
  await click(page, '下一题')
  await material.locator('.katex .mtable').waitFor()
  await material.locator('.katex-error').waitFor()
  assert.match(await material.innerText(), /后的正文/)
  await click(page, '上一题')
  await waitText(page, '已自动保存')
  const attempt = page.url()
  await page.reload()
  await field.waitFor()
  assert.equal(page.url(), attempt)
  assert.equal(await field.inputValue(), '2 + 3 = 5')
  await click(page, '上一题')
  assert.equal(await page.locator('.choice.chosen').count(), 1)
  assert.deepEqual(errors, [])
})
