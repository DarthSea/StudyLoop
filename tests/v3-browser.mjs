import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {database,call,saveSet,chrome,site,click,waitText,startGraph,url,ink} from './v3-fixture.mjs'

const output='.test-results/v3/'
const input=(page,id)=>page.getByLabel('小问 '+id+' 答案',{exact:true})
const snapshot=async(page,name)=>page.screenshot({path:output+name+'.png',animations:'disabled'})
const saved=page=>waitText(page,'已自动保存')
const checkFit=async page=>{
  const info=await page.evaluate(()=>{
    const doc=document.documentElement
    const foot=document.querySelector('.exam-foot').getBoundingClientRect()
    const panes=Array.from(document.querySelectorAll('.pane-scroll')).map(el=>[el.clientHeight,el.scrollHeight])
    return {vw:innerWidth,vh:innerHeight,width:doc.scrollWidth,height:doc.scrollHeight,foot:foot.bottom,panes}
  })
  assert.ok(info.width<=info.vw+1 && info.foot<=info.vh+1 && info.panes.every(([h])=>h>75),JSON.stringify(info))
}
const gradeFor=(attemptId,gradingId)=>({
  type:'GradingResult',schemaVersion:1,subjectId:'discrete-math',examId:'v3-graph-sheet',attemptId,gradingId,gradedBy:'V3 自动化验收',
  results:[
    {questionId:'q1',score:0},{questionId:'q2',score:0},{questionId:'q3',score:0},
    {questionId:'q4',score:9,parts:[{id:'a',score:4,feedback:'度数和与边数正确。'},{id:'b',score:5,feedback:'存在奇度顶点。'},{id:'c',score:0},{id:'d',score:0}],weakTags:['平面图'],deductions:'未说明最后两问。'},
    {questionId:'q5',score:0}
  ]})
test('V3 私人站端到端 · 实际 Chromium、Worker、SQLite、MCP JSON-RPC', {timeout:150000},async t=>{
  await mkdir(output,{recursive:true})
  const db=database()
  t.after(db.close)
  const browser=await chrome()
  t.after(()=>browser.close())
  const result=await saveSet(db)
  assert.equal(result.isError,false,JSON.stringify(result.content))
  assert.equal(result.structuredContent.source.bound,true)
  let offline=false
  const page=await site(browser,db,async(route,req)=>{
    if(offline && req.url().endsWith('/review') && req.postDataJSON()?.action==='submit') {
      await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'暂时无法保存，保留本机副本。'})})
      return true
    }
  })
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  t.after(async()=>{if (!page.isClosed()) await snapshot(page,'last-state').catch(()=>{})})
  await startGraph(page,result.structuredContent.url)
  await saved(page)
  const attemptId=page.url().split('/').at(-1)
  await page.evaluate(()=>document.fonts.ready)
  await t.test('四个独立答案、材料与作答区分开滚动，宽窄屏布局',async()=>{
    assert.equal(await page.locator('.answer-pane textarea').count(),4)
    assert.equal(await page.locator('.answer-pane input[type=file][multiple]').count(),4)
    assert.equal(await page.getByText('整题作答',{exact:true}).count(),0)
    for(const [width,height] of [[1440,900],[1280,720],[1024,768],[760,650],[620,800],[430,880],[390,740],[320,568],[812,390]]){
      await page.setViewportSize({width,height})
      await snapshot(page,'practice-'+width)
      await checkFit(page)
    }
    await page.setViewportSize({width:430,height:880})
    await click(page,'收起材料')
    await page.getByRole('region',{name:'题干与材料'}).waitFor({state:'hidden'})
    await snapshot(page,'collapsed')
    await click(page,'展开材料')
    await page.setViewportSize({width:1280,height:720})
    const diagram=await page.locator('.graph').boundingBox()
    const pane=await page.getByRole('region',{name:'题干与材料'}).boundingBox()
    assert.ok(diagram.y+diagram.height<=pane.y+pane.height,'常见笔记本分辨率可见完整配图')
    // With compact system fonts the complete fixture fits at 600px. Exercise both scroll areas.
    await page.setViewportSize({width:760,height:520})
    await checkFit(page)
    const positions=await page.evaluate(()=>{
      const [left,right]=document.querySelectorAll('.pane-scroll')
      left.scrollTop=60
      const savedLeft=left.scrollTop
      right.scrollTop=280
      return [savedLeft,left.scrollTop,right.scrollTop]
    })
    assert.ok(positions[0]>0&&positions[0]===positions[1]&&positions[2]===280,JSON.stringify(positions))
    await page.setViewportSize({width:1280,height:720})
    await page.evaluate(()=>document.querySelectorAll('.pane-scroll').forEach(el=>el.scrollTop=0))
  })
  await t.test('答题侧栏悬停、点击与关闭不挤压纸面，首页可固定导航',async()=>{
    const box=()=>page.locator('.exam-spread').boundingBox()
    const before=await box()
    const aside=page.locator('.sidebar')
    await aside.waitFor({state:'hidden'})
    await page.mouse.move(2,310)
    await aside.waitFor({state:'visible'})
    await page.mouse.move(120,340)
    await page.mouse.move(660,300)
    await aside.waitFor({state:'hidden'})
    await click(page,'打开侧栏')
    await aside.waitFor({state:'visible'})
    assert.equal(await page.getByRole('button',{name:'固定侧栏'}).count(),0)
    assert.deepEqual(await box(),before)
    await snapshot(page,'overlay')
    await page.keyboard.press('Escape')
    await aside.waitFor({state:'hidden'})
    assert.deepEqual(await box(),before)
    const home=await page.context().newPage()
    try{
      await home.goto(url+'/#home')
      await click(home,'取消固定')
      await click(home,'固定侧栏')
      await home.mouse.move(810,267)
      await home.getByRole('button',{name:'取消固定'}).waitFor()
      assert.equal(await home.locator('.app.docked').count(),1)
      await snapshot(home,'pinned')
    }finally{await home.close()}
  })
  await t.test('中文长输入、Chromium 输入法合成与刷新恢复',async()=>{
    const field=input(page,'a')
    await field.click()
    const cdp=await page.context().newCDPSession(page)
    const mode=async text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length})
    await mode('dingdian')
    await mode('顶点')
    await cdp.send('Input.insertText',{text:'顶点'})
    assert.equal(await field.inputValue(),'顶点')
    const chunk='的度数均为三。由握手定理，度数之和为十八，因此共有九条边。'
    const latency=[]
    for(let i=0;i<100;i++){
      const start=performance.now()
      await page.keyboard.insertText(chunk.repeat(10))
      latency.push(performance.now()-start)
    }
    const expected='顶点'+chunk.repeat(1000)
    assert.equal(await field.inputValue(),expected)
    await saved(page)
    await page.reload()
    assert.equal(await field.inputValue(),expected)
    const metrics={characters:expected.length,events:100,p95Ms:+latency.sort((a,b)=>a-b)[94].toFixed(2),maxMs:+latency.at(-1).toFixed(2)}
    t.diagnostic('测试机浏览器输入耗时 '+JSON.stringify(metrics))
    await writeFile(output+'input-metrics.json',JSON.stringify(metrics))
    await field.fill('每个顶点的度都是 3。度数和为 18，所以边数为 9。')
    await saved(page)
    await input(page,'b').fill('全部顶点的度都是奇数，因此不存在欧拉回路。')
    await page.reload()
    assert.equal(await input(page,'b').inputValue(),'全部顶点的度都是奇数，因此不存在欧拉回路。')
    await saved(page)
  })
  await t.test('真实剪贴板粘贴截图与两张图片多选，各小问独立恢复',async()=>{
    const screenshot=await page.locator('.graph').screenshot()
    const strokes=await ink(page)
    await input(page,'a').focus()
    await page.evaluate(async png=>{
      const blob=new Blob([Uint8Array.from(atob(png),s=>s.charCodeAt(0))],{type:'image/png'})
      await navigator.clipboard.write([new ClipboardItem({'image/png':blob})])
    },screenshot.toString('base64'))
    await page.keyboard.press('Control+v')
    await page.locator('.sub-question').nth(0).locator('.thumb img').waitFor()
    const chooser=page.waitForEvent('filechooser')
    await page.locator('.sub-question').nth(1).getByRole('button',{name:'上传手写答案'}).click()
    const files=await chooser
    assert.equal(files.isMultiple(),true)
    await files.setFiles([{name:'stroke.png',mimeType:'image/png',buffer:strokes},{name:'graph.png',mimeType:'image/png',buffer:screenshot}])
    await page.getByAltText('stroke.png').waitFor()
    await saved(page)
    await page.reload()
    await page.getByAltText('stroke.png').waitFor()
    assert.deepEqual(await page.locator('.sub-question').evaluateAll(list=>list.map(part=>part.querySelectorAll('.thumb').length)),[1,2,0,0])
    await snapshot(page,'attachments')
  })
  offline=true
  await click(page,'交卷')
  await page.getByText(/共 2 个小问未作答/).waitFor()
  await click(page,'确认交卷')
  await waitText(page,'批改请求未完成')
  await page.reload()
  await waitText(page,'批改请求未完成')
  offline=false
  await click(page,'重试批改')
  await waitText(page,'答卷已同步')
  await click(page,'复制批改请求')
  const text=await page.evaluate(()=>navigator.clipboard.readText())
  assert.ok(text.includes(attemptId)&&text.includes('save_studyloop_grade'))
  const gradingId=text.match(/gradingId=([a-z0-9-]+)/i)?.[1]
  assert.ok(gradingId)
  await snapshot(page,'receipt')
  for(let n=1;n<=3;n++){
    const read=await call(db,'get_studyloop_submission',{attemptId,gradingId,page:n})
    assert.equal(read.isError,false,JSON.stringify(read.content).slice(0,220))
    assert.equal(read.structuredContent.nextPage,n===3?null:n+1)
    const image=read.content.find(c=>c.type==='image')
    assert.equal(image.mimeType,'image/png')
    await writeFile(output+'mcp-image-'+n+'.png',Buffer.from(image.data,'base64'))
  }
  const grade=gradeFor(attemptId,gradingId)
  const response=await call(db,'save_studyloop_grade',{grade})
  assert.equal(response.isError,false,JSON.stringify(response.content))
  assert.equal(response.structuredContent.total,9)
  await page.getByText(/已批改 · 9 分/).waitFor({timeout:18000})
  await click(page,'查看评分明细')
  await page.getByText('试卷成绩',{exact:true}).waitFor()
  await snapshot(page,'grade')
  await page.goto(url+'/#wrongs')
  await page.getByText('图论 · 综合分析',{exact:false}).first().waitFor()
  await snapshot(page,'wrongs')
  const second=await site(browser,db)
  await second.goto(url+'/#results/'+attemptId)
  await second.getByText('试卷成绩',{exact:true}).waitFor()
  await click(second,'查看原答卷')
  await second.getByAltText('stroke.png').waitFor()
  await second.goto(url+'/#home')
  await second.getByText('最近学习记录',{exact:true}).waitFor()
  await snapshot(second,'records')
  assert.deepEqual(errors,[])
})
