import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chrome,site,database,call,user,url,click} from './v3-fixture.mjs'
import {arrange,fit,limit} from '../src/atlas/layout.ts'
import {routeFor,trace} from '../src/atlas/paths.ts'

test('320–2000 px 画布、不同批次节点互不相交，曲线两端与移动坐标一致',()=>{
  for(let width=264;width<=2000;width+=13)for(const height of [230,322,389,390,425,648,840]){
    for(let count=0;count<=limit(width,height);count++){
      const frames=arrange(width,height,count)
      const scale=fit(frames,width,height)
      assert.equal(frames.length,count+1)
      for(const [i,a] of frames.entries()){
        assert.ok((Math.abs(a.x)+a.w/2)*scale<=width/2)
        assert.ok((Math.abs(a.y)+a.h/2)*scale<=height/2)
        for(let j=i+1;j<frames.length;j++){
          const b=frames[j]
          assert.ok(Math.abs(a.x-b.x)>=(a.w+b.w)/2+5||Math.abs(a.y-b.y)>=(a.h+b.h)/2+5,
            JSON.stringify({width,height,count,a,b}))
          const lane=routeFor(frames,{a:i,b:j,kind:i?'prerequisite':'directory'},false,{x:width/(2*scale)-12,y:height/(2*scale)-12})
          const path=trace(a,b,lane)
          assert.ok(path,JSON.stringify({width,height,i,j,a,b,lane}))
          const {d,start,end,mid}=path
          const coordinates=d.replace(/[MLCQ]/g,' ').trim().split(/\s+/).map(Number)
          assert.deepEqual(coordinates.slice(0,2),[start.x,start.y])
          assert.deepEqual(coordinates.slice(-2),[end.x,end.y])
          const gap=(p,r)=>Math.max(Math.abs(p.x-r.x)-r.w/2,Math.abs(p.y-r.y)-r.h/2)
          for(const [target,card] of [[start,a],[end,b]]){
            assert.ok(gap(target,card)>=2.95&&gap(target,card)<5.5,JSON.stringify({target,card,lane}))
            assert.ok(Math.abs(target.x)*scale<width/2&&Math.abs(target.y)*scale<height/2)
          }
          if(i)assert.ok(frames.every(f=>gap(mid,f)>0),JSON.stringify({width,height,i,j,mid,lane}))
        }
      }
    }
  }
})

test('空节 → 授权 → MCP 提议 → 页面确认 → 修订冲突 → 撤权，合成身份和桌面浏览器',{timeout:65000},async t=>{
  const db=database(),browser=await chrome()
  t.after(async()=>{await browser.close();db.close()})
  const errors=[]
  const set={type:'QuestionSet',schemaVersion:1,subject:{id:'atlas-int',name:'测试课'},
    chapter:{id:'atlas-int-c',name:'合成章'},section:{id:'atlas-int-s',name:'合成节'},
    exam:{id:'atlas-int-ex',title:'合成练习',questions:[{id:'q1',type:'short',points:1,prompt:'画一个简单的三角形。'}]}}
  const point={id:'triangle',title:'三角形',subjectId:set.subject.id,chapterId:set.chapter.id,sectionId:set.section.id,
    mnemonic:'三条边',explanation:'由三条线段首尾连接而成。',source:'合成讲义 1',links:[]}
  const read=(owner=user)=>call(db,'list_studyloop_concepts',{subjectId:set.subject.id},owner)
  const propose=(value,expectedVersion)=>call(db,'propose_studyloop_concept',{point:value,expectedVersion})
  assert.equal((await call(db,'import_question_set',{questionSet:set})).isError,false)
  const page=await site(browser,db)
  page.on('pageerror',e=>errors.push(e.message))
  const save=async name=>{
    await mkdir('.test-results/atlas-integration',{recursive:true})
    await page.screenshot({path:'.test-results/atlas-integration/'+name+'.png',animations:'disabled'})
  }
  const dialog=page.getByRole('dialog')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto(url+'/#library')
  const more=page.locator('.shelf-expand'); if(await more.count()&&await more.first().isVisible())await more.first().click()
  await page.locator('.u308-it').filter({hasText:'测试课'}).click()
  await click(page,'知识图谱')
  await click(page,'章节 · 合成章')
  await click(page,'小节 · 合成节')
  await page.getByText('还没有知识点',{exact:true}).waitFor()
  await save('empty')
  assert.equal((await read()).isError,true)
  assert.equal((await propose(point,0)).isError,true)
  const grant=async i=>{
    await click(page,'Agent 权限')
    await dialog.locator('input[type=radio]').nth(i).check()
    await click(page,'保存权限')
    await dialog.waitFor({state:'hidden'})
  }
  await grant(2)
  assert.equal((await propose(point,0)).structuredContent.status,'draft')
  assert.deepEqual((await read()).structuredContent.points,[])
  await click(page,'刷新图谱')
  await click(page,'1 待核实')
  await dialog.locator('.at-result').click()
  await page.locator('.at-source').filter({hasText:'Agent 提议 · 已记录来源会话'}).waitFor()
  await save('agent-draft')
  await page.getByLabel('我已核对这份草稿').check()
  await click(page,'确认收录')
  await page.getByText('已确认 · v2').waitFor()
  assert.equal((await read()).structuredContent.points[0].title,point.title)
  assert.equal((await read('second-account')).isError,true)
  await click(page,'编辑')
  const field=dialog.getByLabel('知识点名称')
  await field.fill('本机未保存的内容')
  page.once('dialog',d=>d.dismiss())
  await page.keyboard.press('Escape')
  assert.equal(await field.inputValue(),'本机未保存的内容')
  assert.equal((await propose({...point,title:'待审修订'},2)).structuredContent.version,3)
  await click(page,'保存草稿')
  await dialog.getByRole('alert').filter({hasText:'知识点已更新'}).waitFor()
  assert.equal(await field.inputValue(),'本机未保存的内容')
  await save('conflict')
  page.once('dialog',d=>d.accept())
  await click(page,'取消')
  await click(page,'刷新图谱')
  await click(page,'待核实稿 v3')
  await click(page,'退回草稿')
  await click(page,'确认退回')
  await page.getByText('已确认 · v2').waitFor()
  await grant(0)
  assert.equal((await read()).isError,true)
  assert.equal((await propose(point,2)).isError,true)
  assert.deepEqual(errors,[])
})
