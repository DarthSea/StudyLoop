import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,readFile} from 'node:fs/promises'
import {chrome,site,call,url,click,saveSet,data,waitText} from './v3-fixture.mjs'
import {materialEnv,pack} from './material-env.mjs'

const dir='.test-results/atlas-learning'
const ok=r=>{assert.equal(r.isError,false,r.content[0].text.slice(0,140));return r.structuredContent}
const row=(type,page)=>page.locator('.at-learning').filter({hasText:type})
const shot=async(p,name)=>p.screenshot({path:dir+'/'+name+'.png',animations:'disabled'})
const noOverflow=async p=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
async function open(t){
  const db=materialEnv(),browser=await chrome(),page=await site(browser,db)
  const errors=[]
  t.after(async()=>{
    try{await browser.close()}finally{db.close()}
    assert.deepEqual(errors,[])
  })
  await mkdir(dir,{recursive:true})
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copied=text}}}))
  page.on('pageerror',e=>errors.push(e.message))
  const grant=async index=>{
    await click(page,'Agent 权限')
    const dialog=page.getByRole('dialog')
    await dialog.locator('input[type=radio]').nth(index).check()
    if(index===3)await shot(page,'access')
    await click(page,'保存权限')
    await dialog.waitFor({state:'hidden'})
  }
  return {db,page,browser,grant}
}

test('网页新建本机目录 → 单节连接 → 聊天精确定位 → 新浏览器恢复，不制造试卷',{timeout:45000},async t=>{
  const {db,page:p,browser,grant}=await open(t)
  const q={subject:'合成信号课',chapter:'第四章 采样',section:'理想采样',title:'采样周期'}
  const start=db.store.prepare('SELECT COUNT(*) AS total FROM studyloop_imports').get().total
  await p.goto(url+'/#library')
  for(const [add,title] of [['新建科目',q.subject],['新增章节',q.chapter],['新增小节',q.section]]){
    await click(p,add)
    await p.getByLabel('名称',{exact:true}).fill(title)
    await click(p,'保存')
    const item=p.locator('.course-tree button[title="'+title+'"]')
    await item.waitFor()
    if(title!==q.section&&await item.getAttribute('aria-expanded')!=='true')await item.click()
    if(title===q.section)await item.click()
  }
  await click(p,'知识图谱')
  if(!p.url().includes('#atlas/'))await click(p,'打开'+q.subject+'知识图谱')
  if(p.url().split('#atlas/')[1].split('/').length===1)await click(p,'章节 · '+q.chapter)
  if(p.url().split('#atlas/')[1].split('/').length===2)await click(p,'小节 · '+q.section)
  await click(p,'连接此小节')
  await shot(p,'local-section')
  await click(p,'确认连接')
  await waitText(p,'新增知识点')
  assert.equal((await call(db,'locate_studyloop_concept',q)).isError,true)
  await grant(3)
  const path=ok(await call(db,'locate_studyloop_concept',q))
  assert.equal(path.match,'none')
  assert.equal(path.canSync,true)
  assert.equal(db.store.prepare('SELECT COUNT(*) AS total FROM studyloop_imports').get().total,start)
  assert.equal(db.store.prepare('SELECT COUNT(*) AS total FROM studyloop_atlas_directories').get().total,1)
  const peer=await site(browser,db)
  await peer.goto(url+path.path)
  await waitText(peer,'新增知识点')
  await peer.locator('.at-directory h2').filter({hasText:q.section}).waitFor()
  await click(peer,'书架')
  await peer.getByRole('button',{name:'打开'+q.subject+'知识图谱'}).waitFor()
  const other=await site(browser,db,undefined,'other-test-user')
  await other.goto(url+path.path)
  await other.locator('.at-empty').filter({hasText:'没有找到这门科目。'}).waitFor()
  assert.equal(await other.getByText(q.section).count(),0)
})

test('聊天请求 → 带页码的新课 → 并行抵达防误确认 → 复习 → 自评更正撤回 → 保留引用与撤权',{timeout:65000},async t=>{
  const {db,page:p,grant}=await open(t)
  ok(await saveSet(db))
  const meta={title:'图的术语与通路',subject:data.subject.name,chapter:data.chapter.name,year:'2026',kind:'讲义',format:'PDF',filename:'graph.pdf',mime:'application/pdf'}
  const file=await (await db.request('upload',pack(await readFile(new URL('./fixtures/graph.pdf',import.meta.url)),meta,['第一页','第二页']))).json()
  const ref={id:file.file.id,title:meta.title,position:2,format:'PDF'}
  const scope={subject:data.subject.id,chapter:data.chapter.id,section:data.section.id}
  const where={...scope,title:'握手定理'}
  const locate=()=>call(db,'locate_studyloop_concept',where)
  await p.goto(url+'/#atlas/'+Object.values(scope).join('/'))
  await waitText(p,'如何从聊天同步')
  await grant(3)
  await click(p,'复制聊天同步请求')
  await click(p,'复制请求')
  await waitText(p,'已复制')
  const text=await p.evaluate(()=>window.__copied)
  assert.ok(text.includes('新课')&&text.includes(JSON.stringify(scope))&&!text.includes(data.subject.name))
  await shot(p,'copy')
  await p.keyboard.press('Escape')
  const {subjectId,chapterId,sectionId,match}=ok(await locate())
  assert.equal(match,'none')
  const point={subjectId,chapterId,sectionId,id:'degrees',title:where.title,mnemonic:'每条边贡献两个端点',
    explanation:'无向图中，每条边对所有顶点的度数和贡献 2。因此，度数之和等于边数的两倍。',
    example:'三角形有三条边，三个顶点的度数相加是 6。',source:'合成讲义 · 边与度数',references:[ref],links:[]}
  const proposed=ok(await call(db,'propose_studyloop_concept',{point,expectedVersion:0,operationId:'graph-content'}))
  await click(p,'刷新图谱')
  await click(p,'1 待核实')
  await p.locator('.at-result').click()
  await p.getByLabel('我已核对这份草稿').check()
  const lesson={subjectId,chapterId,sectionId,id:point.id,version:proposed.version,expectedRevision:0,confirmed:true,
    proposalOperationId:'graph-content',operationId:'graph-lesson',activity:{kind:'lesson',source:'课堂记录 · 合成讲义第 2 页',reviewOn:'2027-01-02'}}
  assert.equal(ok(await call(db,'sync_studyloop_learning',lesson)).status,'pending')
  await click(p,'确认收录')
  await p.locator('.at-reader [role=alert]').waitFor()
  assert.equal(ok(await locate()).match,'none')
  await click(p,'重新读取')
  await p.locator('.at-staged').waitFor()
  await p.getByLabel('我已核对这份草稿').check()
  await shot(p,'pending')
  await click(p,'确认收录')
  await row('新课 · 未自评',p).waitFor()
  const result=ok(await locate())
  assert.equal(result.learning.revision,1)
  assert.equal(result.learning.current.rating,null)
  await click(p,'复制聊天同步请求')
  await click(p,'复制请求')
  await waitText(p,'已复制')
  const repeat=await p.evaluate(()=>window.__copied)
  assert.ok(repeat.includes('本次复习')&&repeat.includes('"id":"degrees"')&&!repeat.includes('课堂记录'))
  await p.keyboard.press('Escape')
  const review={subjectId,chapterId,sectionId,id:point.id,version:result.matches[0].version,expectedRevision:1,confirmed:true,operationId:'graph-review',
    activity:{kind:'review',source:'复习 · 合成用户确认',selfAssessment:{value:'needsReview',basis:'自述需要再复习一次'},note:'仅本人可见'}}
  assert.equal(ok(await call(db,'sync_studyloop_learning',review)).status,'recorded')
  assert.equal(ok(await call(db,'sync_studyloop_learning',review)).duplicate,true)
  await click(p,'刷新图谱')
  await row('还需复习',p).waitFor()
  await p.locator('.at-learning').scrollIntoViewIfNeeded()
  await noOverflow(p)
  await shot(p,'review-day')
  await p.getByLabel('夜晚',{exact:true}).click()
  await p.locator('html[data-theme=dark]').waitFor()
  await shot(p,'review-night')
  await click(p,'历史')
  await waitText(p,'笔记 · 仅本人可见')
  assert.equal(await p.locator('.at-journal .at-log-entry').count(),2)
  await p.keyboard.press('Escape')
  await click(p,'记录学习')
  const d=p.getByRole('dialog')
  await d.getByLabel('本次记录').selectOption('correction')
  await d.getByLabel('自评（可选）').selectOption('understood')
  await d.getByLabel('更正或撤回原因').fill('已核对，能独立说明原因')
  await shot(p,'correction')
  await click(p,'保存记录')
  await row('自评 · 已理解',p).waitFor()
  await p.reload()
  await row('自评 · 已理解',p).waitFor()
  await p.setViewportSize({width:375,height:800})
  await click(p,'记录学习')
  await d.getByLabel('本次记录').selectOption('clear')
  await d.getByLabel('更正或撤回原因').fill('误记，撤回自评')
  await noOverflow(p)
  await click(p,'确认撤回')
  await row('已撤回当前状态',p).waitFor()
  await noOverflow(p)
  await p.setViewportSize({width:1440,height:900})
  await click(p,'编辑')
  await d.getByLabel('简记 / 口诀').fill('每条边都算两次')
  await click(p,'保存草稿')
  await p.getByLabel('我已核对这份草稿').check()
  await click(p,'确认收录')
  await row('已撤回当前状态',p).waitFor()
  const popup=p.context().waitForEvent('page')
  await p.locator('.at-source a').click()
  const pdf=await popup
  await pdf.locator('.reader.loaded canvas[aria-label*="第 2 页"]').waitFor({timeout:16000})
  await pdf.close()
  await grant(0)
  assert.equal((await locate()).isError,true)
  assert.equal((await call(db,'sync_studyloop_learning',review)).isError,true)
  await row('已撤回当前状态',p).waitFor()
  assert.equal(db.store.prepare('SELECT COUNT(*) AS total FROM studyloop_atlas_learning').get().total,4)
})
