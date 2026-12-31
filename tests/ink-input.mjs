import {visualChecks} from './visual-checks.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {chrome,database,site,click,waitText,url} from './v3-fixture.mjs'

test('手写输入 · 默认触屏翻页、切换手指书写、压感笔、独立草稿和订正',{timeout:45000},async t=>{
  const db=database(),browser=await chrome()
  t.after(async()=>{await browser.close();db.close()})
  const p=await site(browser,db), dev=await p.context().newCDPSession(p)
  const faults=[],posted=[]
  p.on('pageerror',e=>faults.push(e.message))
  p.on('request',r=>{if(r.method()!=='GET')posted.push(r.method())})
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
  await dev.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:3})
  const canvas=p.locator('canvas.ink-canvas').first()
  const ready=()=>p.waitForFunction(()=>document.querySelector('canvas.ink-canvas')?.width>1)
  const toggle=p.getByRole('switch',{name:'手指书写'})
  const marked=()=>canvas.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v!==0))
  const shot=async name=>{
    assert.deepEqual(await p.evaluate(visualChecks),[],name)
    if(process.env.STUDYLOOP_SHOTS)await p.screenshot({path:join(process.env.STUDYLOOP_SHOTS,name+'.png'),animations:'disabled'})
  }
  async function draw(points,pen=false){
    const box=await canvas.boundingBox()
    const path=points.map(([x,y])=>({x:Math.round(box.x+x),y:Math.round(box.y+y)}))
    for(let i=0;i<path.length;i++){
      const first=i===0
      if(pen)await dev.send('Input.dispatchMouseEvent',{type:first?'mousePressed':'mouseMoved',pointerType:'pen',button:'left',buttons:1,force:first?0.25:0.8,...path[i]})
      else await dev.send('Input.dispatchTouchEvent',{type:first?'touchStart':'touchMove',touchPoints:[{id:1,...path[i]}]})
    }
    if(pen)await dev.send('Input.dispatchMouseEvent',{type:'mouseReleased',pointerType:'pen',button:'left',buttons:0,...path.at(-1)})
    else await dev.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  }
  await p.goto(url+'/?ink-demo=1')
  await ready()
  assert.equal(await toggle.isChecked(),false)
  assert.equal(await p.getByRole('button',{name:'手写',exact:true}).getAttribute('aria-pressed'),'true')
  const two=[[38,26],[41,21],[48,18],[54,19],[59,23],[58,29],[53,34],[40,44],[37,46],[50,45],[59,46]]
  await draw(two)
  assert.ok(!await marked())
  const field=p.locator('.answer-pane .pane-scroll')
  await draw([[94,102],[94,79],[94,50],[94,24]])
  await p.waitForFunction(()=>document.querySelector('.answer-pane .pane-scroll').scrollTop>0)
  assert.ok(!await marked())
  await field.evaluate(el=>el.scrollTo({top:0,behavior:'instant'}))
  const penMarker=p.locator('.ink-pen-pointer').first()
  const box=await canvas.boundingBox()
  await dev.send('Input.dispatchMouseEvent',{type:'mouseMoved',pointerType:'pen',button:'none',buttons:0,x:Math.round(box.x+38),y:Math.round(box.y+26)})
  await penMarker.waitFor({state:'visible'})
  assert.ok(!await marked())
  await draw(two,true)
  assert.ok(await marked())
  await click(p,'撤销笔迹')
  assert.ok(!await marked())
  await toggle.check()
  // Chromium publishes touch-action to the compositor on the next frame.
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('canvas.ink-canvas')).touchAction==='none')
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  await draw(two)
  assert.ok(await marked())
  await click(p,'撤销笔迹')
  assert.ok(!await marked())
  await click(p,'重做笔迹')
  assert.ok(await marked())
  await draw([[74,42],[71,51]],true)
  await draw([[110,19],[92,19],[91,31],[99,28],[108,29],[111,36],[108,44],[101,47],[92,44]],true)
  await draw([[125,42],[122,51]],true)
  await draw([[161,33],[154,26],[147,24],[142,27],[141,35],[145,41],[151,41],[158,36],[167,28],[173,25],[180,26],[183,33],[181,40],[175,42],[166,38],[161,32]],true)
  await waitText(p,'已自动保存')
  await shot('01-固定材料与手写')
  await p.reload()
  await ready()
  assert.ok(await toggle.isChecked())
  assert.ok(await marked())
  await p.goto(url+'/?ink-demo=choices')
  await ready()
  await click(p,'拖动试卷')
  assert.match(await canvas.evaluate(el=>getComputedStyle(el).touchAction),/pan-y/)
  await draw(two)
  assert.ok(!await marked())
  await click(p,'钢笔')
  await draw([[30,30],[43,49],[66,20]])
  assert.ok(await marked())
  await p.getByRole('radio',{name:/B.*8 条/}).click()
  await p.locator('.scratch-saving').waitFor({state:'hidden'})
  await p.emulateMedia({colorScheme:'dark'})
  await p.locator('.swatches [data-swatch=black]').click()
  await p.locator('html[data-palette=black][data-scheme=dark]').waitFor()
  assert.match(await canvas.evaluate(c=>getComputedStyle(c).filter),/invert/)
  await shot('02-选择题与草稿')
  assert.equal(await p.locator('.u015-opt.chosen .u015-ic').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(41, 151, 255)')
  await p.locator('.swatches [data-swatch=white]').click()
  await p.locator('html[data-palette=white][data-scheme=light]').waitFor()
  assert.equal(await canvas.evaluate(c=>getComputedStyle(c).filter),'none')
  assert.ok(await marked())
  await p.goto(url+'/?ink-demo=review')
  await ready()
  assert.ok(await toggle.isChecked())
  assert.ok(!await marked())
  await click(p,'蓝色钢笔')
  for(const [a,b] of [[[70,64],[176,64]],[[176,64],[276,64]],[[176,64],[176,135]],[[176,135],[176,201]],[[276,64],[372,64]]]){
    await draw([a,b])
  }
  for(const [x,y] of [[70,64],[176,64],[276,64],[372,64],[176,135],[176,201]]){
    await draw(Array.from({length:19},(_,i)=>[x+10*Math.cos(Math.PI*i/9),y+10*Math.sin(Math.PI*i/9)]),true)
  }
  assert.ok(await marked())
  await toggle.uncheck()
  assert.ok(await marked())
  await shot('03-手写订正')
  for(const width of [760,375]){
    await p.setViewportSize({width,height:812})
    await shot('04-订正工具栏-'+width)
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.ok(await toggle.isVisible())
    const bar=p.locator('.review-pen-bar')
    assert.ok(await bar.evaluate(el=>{
      const box=el.getBoundingClientRect()
      return [...el.querySelectorAll('button,select,.finger-switch')].every(control=>{
        const r=control.getBoundingClientRect()
        return r.left>=box.left&&r.right<=box.right
      })
    }),'clipped ink toolbar at '+width)
    assert.ok(await bar.getByText('蓝',{exact:true}).isVisible())
  }
  assert.deepEqual(posted,[])
  assert.deepEqual(faults,[])
})
