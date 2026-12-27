import test from 'node:test'
import assert from 'node:assert/strict'
import {database,saveSet,chrome,site,click,waitText} from './v3-fixture.mjs'

const attempt=page=>page.evaluate(()=>new Promise((resolve,reject)=>{
  const request=indexedDB.open('StudyLoop')
  request.onerror=()=>reject(request.error)
  request.onsuccess=()=>{
    const db=request.result
    const query=db.transaction('state').objectStore('state').get('workspace')
    query.onsuccess=()=>{db.close();resolve(query.result.attempts.find(a=>a.id===location.hash.split('/').at(-1)))}
  }
}))
test('真实一分钟计时，末次输入先于锁卷，自动同步尊重考前选择',{timeout:105000},async t=>{
  const browser=await chrome()
  t.after(()=>browser.close())
  await Promise.all([true,false].map(async sync=>{
    const db=database()
    t.after(db.close)
    const saved=await saveSet(db)
    const page=await site(browser,db)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(saved.structuredContent.url)
    await page.getByText('考试模式',{exact:true}).click()
    await page.getByRole('spinbutton',{name:'考试时长（分钟）'}).fill('1')
    const box=page.getByRole('checkbox',{name:/到时将答卷/})
    assert.ok(await box.isChecked())
    if(!sync)await box.uncheck()
    await click(page,'进入答题')
    await page.getByRole('button',{name:/第 4 题，/}).click()
    await click(page,'键盘')
    const input=page.getByLabel('小问 a 答案',{exact:true})
    await input.fill('开始作答。')
    await waitText(page,'已自动保存')
    const a=await attempt(page)
    assert.equal(a.reviewOnExpiry,sync)
    const deadline=Date.parse(a.deadline)
    const lastInput='最后一笔：顶点的度数为三。'
    // Schedule a native textarea input ~100 ms before expiry in the Chromium renderer.
    const delta=await input.evaluate((field,{deadline,text})=>new Promise(resolve=>{
      setTimeout(()=>{
        const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set
        set.call(field,text)
        field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}))
        resolve(deadline-Date.now())
      },Math.max(0,deadline-Date.now()-105))
    }),{deadline,text:lastInput},{timeout:80000})
    t.diagnostic(JSON.stringify({sync,msUntilDeadline:delta}))
    assert.ok(delta>0&&delta<200)
    await waitText(page,sync?'答卷已同步':'已交卷，待批改')
    const current=await attempt(page)
    assert.equal(current.submittedAt,a.deadline)
    assert.equal(current.answers.q4.parts.a.text,lastInput)
    assert.ok(current.elapsedMs>=59900&&current.elapsedMs<=60100)
    assert.equal(await page.locator('.answer-pane textarea').count(),0)
    const rows=db.store.prepare('SELECT payload FROM studyloop_submissions').all()
    assert.equal(rows.length,sync?1:0)
    if(sync)assert.equal(JSON.parse(rows[0].payload).answers.q4.parts.a.text,lastInput)
    await page.reload()
    await waitText(page,lastInput)
    assert.equal(db.store.prepare('SELECT count(*) AS n FROM studyloop_submissions').get().n,sync?1:0)
    assert.deepEqual(errors,[])
    await page.context().close()
  }))
})
