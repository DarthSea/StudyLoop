import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chrome,site,call,url,click,saveSet,data,waitText,database} from './v3-fixture.mjs'

const dir='.test-results/chat-learning'
const ok=r=>{assert.equal(r.isError,false,r.content[0].text.slice(0,140));return r.structuredContent}
const shot=async(p,name)=>p.screenshot({path:dir+'/'+name+'.png',animations:'disabled'})
const start='start_studyloop_lesson',finish='finish_studyloop_lesson'
const topic='握手定理'
const query={mode:'lesson',topic,subject:data.subject.name,section:data.section.name}
const review={mode:'review',topic}
const draft={mnemonic:'一条边，两个端点。',explanation:'无向图中，每条边都为度数之和贡献 2，所以所有顶点的度数之和是边数的两倍。',
  example:'三角形有三条边，度数之和为 6。',source:'合成课堂 · 按端点计数'}
const noOverflow=async p=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
const section=url+'/#atlas/'+[data.subject.id,data.chapter.id,data.section.id].join('/')
async function open(t){
  const db=database(),browser=await chrome(),page=await site(browser,db)
  const errors=[]
  t.after(async()=>{
    try{await browser.close()}finally{db.close()}
    assert.deepEqual(errors,[])
  })
  ok(await saveSet(db))
  await mkdir(dir,{recursive:true})
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.addInitScript(()=>{
    window.__copies=0
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{window.__copies++;throw Error('剪贴板不可用')}}})
  })
  page.on('pageerror',e=>errors.push(e.message))
  return {db,page,browser}
}

test('浏览器从书架开启 → 合成 MCP 新课 → 返回待核实 → 复习即时记录 → 重开撤权，零剪贴板',{timeout:55000},async t=>{
  const {db,page:p,browser}=await open(t)
  // Playwright normally forces document.hasFocus() in every tab. Disable that
  // emulation here so switching tabs generates real browser blur/focus events.
  const tab=await p.context().newCDPSession(p)
  const other=await p.context().newPage()
  await p.bringToFront()
  await p.goto(url+'/#atlas')
  await click(p,'打开'+data.subject.name+'知识图谱')
  await click(p,'章节 · '+data.chapter.name)
  await click(p,'小节 · '+data.section.name)
  await waitText(p,'如何从聊天同步')
  assert.equal(ok(await call(db,start,query)).status,'setup')
  await click(p,'如何从聊天同步')
  await click(p,'设置本科目权限')
  const modal=p.getByRole('dialog')
  const radio=modal.getByRole('radio',{name:/聊天直接同步/})
  assert.equal(await radio.isChecked(),false)
  await radio.check()
  await shot(p,'01-access')
  await click(p,'保存权限')
  await modal.waitFor({state:'hidden'})
  const summary=p.locator('.at-live summary')
  await summary.focus()
  await p.keyboard.press('Enter')
  await waitText(p,'管理本科目权限')
  assert.equal(await p.getByRole('button',{name:'复制聊天同步请求'}).count(),0)
  await p.locator('.at-live').scrollIntoViewIfNeeded()
  await shot(p,'02-guide')
  await tab.send('Emulation.setFocusEmulationEnabled',{enabled:false})
  await other.bringToFront()
  await p.waitForFunction(()=>!document.hasFocus())
  const ready=ok(await call(db,start,query))
  assert.equal(ready.status,'ready')
  const body={lesson:ready.lesson,draft,confirmed:true}
  const handIn=ok(await call(db,finish,body))
  assert.equal(handIn.status,'pending')
  await p.bringToFront()
  await p.waitForFunction(()=>document.hasFocus())
  await click(p,'1 待核实')
  await p.locator('.at-result').click()
  await p.locator('.at-staged').waitFor()
  assert.equal(p.url(),handIn.url)
  await p.getByLabel('我已核对这份草稿').check()
  await shot(p,'03-pending')
  await click(p,'确认收录')
  const log=p.locator('.at-learning')
  await log.filter({hasText:'新课 · 未自评'}).waitFor()
  const notice=p.locator('.study-feedback').getByRole('button',{name:'关闭提示'}).first()
  if(await notice.isVisible())await notice.click()
  await other.bringToFront()
  const second=ok(await call(db,start,review))
  assert.equal(second.lesson.id,handIn.id)
  const update={lesson:second.lesson,confirmed:true,selfAssessment:{value:'understood',basis:'合成自评 · 能说明端点计数'}}
  assert.equal(ok(await call(db,finish,update)).status,'recorded')
  assert.equal(ok(await call(db,finish,update)).duplicate,true)
  await p.bringToFront()
  await log.filter({hasText:'复习 · 自评 · 已理解'}).waitFor()
  await summary.click()
  await p.locator('.at-live blockquote').filter({hasText:topic}).waitFor()
  await p.locator('.at-live').scrollIntoViewIfNeeded()
  await shot(p,'04-review')
  assert.equal(await p.evaluate(()=>window.__copies),0)
  await p.getByLabel('夜晚',{exact:true}).click()
  await p.locator('html[data-theme=dark]').waitFor()
  await shot(p,'05-night')
  await noOverflow(p)
  const peer=await site(browser,db)
  await peer.goto(handIn.url)
  await peer.locator('.at-live summary').waitFor()
  await click(peer,'历史')
  assert.equal(await peer.locator('.at-journal .at-log-entry').count(),2)
  await peer.keyboard.press('Escape')
  await click(peer,'Agent 权限')
  await peer.getByRole('radio',{name:/^关闭/}).check()
  await click(peer,'保存权限')
  await waitText(peer,'如何从聊天同步')
  assert.equal(ok(await call(db,start,review)).status,'setup')
  assert.equal((await call(db,finish,update)).isError,true)
  await other.bringToFront()
  await p.bringToFront()
  await waitText(p,'如何从聊天同步')
  assert.equal(await p.evaluate(()=>window.__copies),0)
})

test('旧版按次授权保留，切回书架自动更新数量，小窗按键操作无横向溢出',{timeout:35000},async t=>{
  const {db,page:p}=await open(t)
  await p.goto(section)
  await waitText(p,'如何从聊天同步')
  await click(p,'Agent 权限')
  await p.getByRole('radio',{name:/^学习同步/}).check()
  await click(p,'保存权限')
  await waitText(p,'复制聊天同步请求')
  assert.equal(ok(await call(db,start,query)).status,'setup')
  await click(p,'启用聊天直接同步')
  await p.setViewportSize({width:390,height:844})
  await p.getByRole('radio',{name:/聊天直接同步/}).check()
  await noOverflow(p)
  await click(p,'保存权限')
  await p.locator('.at-live summary').click()
  await waitText(p,'管理本科目权限')
  await noOverflow(p)
  await p.locator('.at-live').scrollIntoViewIfNeeded()
  await shot(p,'06-narrow')
  await click(p,'书架')
  await p.locator('.atlas-volume').first().waitFor()
  const lesson=ok(await call(db,start,query)).lesson
  const saved=ok(await call(db,finish,{lesson,confirmed:true,draft}))
  await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await click(p,'1 份待核实')
  await p.locator('.at-result').click()
  await p.locator('.at-staged').waitFor()
  assert.equal(p.url(),saved.url)
  await noOverflow(p)
})
