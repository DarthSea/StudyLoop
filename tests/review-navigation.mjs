import test from 'node:test'
import assert from 'node:assert/strict'
import {chrome,site,url,database,click,ink} from './v3-fixture.mjs'

// Run only in the intercepted Chromium test origin with its own temporary database.
test('错题本 · 分场、筛选、订正草稿、评分版本和切题',{timeout:38000},async t=>{
  const db=database(),browser=await chrome()
  t.after(async()=>{await browser.close();db.close()})
  const p=await site(browser,db)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  const start=url+'/?ink-demo=1#wrongs'
  await p.goto(start)
  await p.getByLabel('搜索错题').waitFor()
  await p.evaluate(async()=>{
    const name=(await indexedDB.databases()).find(d=>d.name.startsWith('StudyLoop-ink-trial-')).name
    await new Promise((resolve,reject)=>{
      const connect=indexedDB.open(name)
      connect.onsuccess=()=>{
        const db=connect.result, tx=db.transaction('state','readwrite'), store=tx.objectStore('state')
        const get=store.get('workspace')
        get.onsuccess=()=>{
          const s=get.result, source=s.attempts[0]
          s.attempts=[];s.grades=[]
          for(const [i,subject,chapter,exam,title] of [
            [1,'离散数学','第十章 图论','a','图论综合练习'],[2,'离散数学','第十章 图论','a','图论综合练习'],
            [3,'离散数学','第九章 关系','b','关系与闭包'],[4,'数据结构','第五章 树','c','树与二叉树']]){
            const attempt=structuredClone(source), set=attempt.snapshot
            attempt.id='attempt'+i; attempt.examId=set.exam.id='exam'+exam
            set.exam.title=title
            set.subject={id:i===4?'cs':'math',name:subject}
            set.chapter={id:'ch'+exam,name:chapter}
            set.section={id:'sec'+exam,name:title}
            attempt.submittedAt=attempt.updatedAt=new Date(Date.UTC(2026,9,i,4)).toISOString()
            const questions=set.exam.questions
            attempt.answers.tree={selected:[],text:'示例',marked:false,images:[],parts:{}}
            s.attempts.push(attempt)
            for(const rev of i===2 ? [1,2]:[1]){
              s.grades.push({type:'GradingResult',schemaVersion:1,attemptId:attempt.id,examId:set.exam.id,
                subjectId:set.subject.id,gradingId:'grade'+i+'v'+rev,gradedBy:'测试版本 '+rev,importedAt:attempt.submittedAt,advice:'',
                results:questions.map((q,j)=>({questionId:q.id,score:j===1 ? (rev===2 ? q.points:1):0,weakTags:[],errorTypes:[],
                  explanation:'解析 '+i+'-'+rev,correctAnswer:'',deductions:'',parts:q.parts.map(part=>({id:part.id,score:0,feedback:''}))}))})
            }
          }
          store.put(s,'workspace')
        }
        tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>reject(tx.error)
      }
    })
  })
  await p.reload()
  const session=p.locator('[data-attempt="attempt2"]')
  await session.waitFor()
  assert.equal(await p.locator('.book-subject').count(),2)
  assert.equal(await p.locator('.book-chapter').count(),3)
  assert.equal(await p.locator('.book-sitting').count(),4)
  assert.equal(await p.locator('.book-question').count(),0)
  assert.match(await session.innerText(),/第 2 次/)
  assert.equal(await session.locator('..').locator('.book-sitting').first().getAttribute('data-attempt'),'attempt2')
  await session.locator('.book-trigger').click()
  assert.equal(await session.locator('.book-question').count(),2)
  if(process.env.STUDYLOOP_BOOK_SCREEN) await p.screenshot({path:process.env.STUDYLOOP_BOOK_SCREEN})
  await p.getByLabel('搜索错题').fill('图论综合')
  assert.equal(await p.locator('.book-sitting').count(),2)
  await session.getByRole('button',{name:'开始订正'}).click()
  const jump=p.getByLabel('跳转题号'), scope=p.getByLabel('浏览范围')
  assert.equal(await jump.inputValue(),'path')
  assert.equal(await scope.inputValue(),'matches')
  assert.ok(await p.getByRole('button',{name:'上一题'}).isDisabled())
  const editor=p.getByLabel('我的订正过程',{exact:true})
  await editor.fill('第 1 题的演算')
  await editor.press('ArrowRight')
  assert.equal(await jump.inputValue(),'path')
  await p.getByLabel('上传订正图片').setInputFiles({name:'scratch.png',mimeType:'image/png',buffer:await ink(p)})
  await p.getByAltText('scratch.png').waitFor()
  await click(p,'下一题')
  assert.equal(await jump.inputValue(),'degree')
  assert.equal(await editor.inputValue(),'')
  assert.ok(await p.getByRole('button',{name:'下一题'}).isDisabled())
  await click(p,'上一题')
  assert.equal(await editor.inputValue(),'第 1 题的演算')
  await p.getByAltText('scratch.png').waitFor()
  await click(p,'保存订正')
  await p.getByText('订正历史 · 1 个版本',{exact:true}).waitFor()
  await click(p,'返回错题本')
  assert.equal(await p.getByLabel('搜索错题').inputValue(),'图论综合')
  assert.equal(await session.locator('.book-question').count(),2)
  await session.getByRole('button',{name:'继续订正'}).click()
  assert.equal(await jump.inputValue(),'degree')
  await click(p,'返回评分明细')
  await p.getByLabel('批改版本').selectOption('grade2v1')
  await p.getByRole('button',{name:'批改与订正',exact:true}).first().click()
  assert.equal(await scope.inputValue(),'all')
  await click(p,'下一题')
  assert.equal(await jump.inputValue(),'tree')
  await p.getByText('解析 2-1',{exact:true}).waitFor()
  await p.setViewportSize({width:390,height:780})
  await p.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight))
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 && document.querySelector('.review-turns').getBoundingClientRect().top<100))
  await click(p,'下一题')
  await click(p,'返回评分明细')
  assert.equal(await p.getByLabel('批改版本').inputValue(),'grade2v1')
  await p.goto(start)
  await session.waitFor()
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  assert.deepEqual(errors,[])
})

test('手写订正 · 抬笔立即切题、刷新、正式保存和版本隔离',{timeout:32000},async t=>{
  const db=database(),browser=await chrome()
  t.after(async()=>{await browser.close();db.close()})
  const p=await site(browser,db)
  const errors=[],posted=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(r.method()!=='GET')posted.push(r.url())})
  await p.goto(url+'/?ink-demo=review')
  const pad=p.locator('.review-writing canvas')
  const ready=()=>p.waitForFunction(()=>document.querySelector('.review-writing canvas')?.width>1)
  const hasInk=()=>pad.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v))
  const draw=async offset=>{
    await ready()
    const r=await pad.boundingBox()
    await p.mouse.move(r.x+60+offset,r.y+35)
    await p.mouse.down()
    await p.mouse.move(r.x+94+offset,r.y+72,{steps:4})
    await p.mouse.move(r.x+136+offset,r.y+12,{steps:6})
    await p.mouse.up()
  }
  await ready()
  assert.equal(await p.getByLabel('跳转题号').inputValue(),'tree')
  const left=p.getByRole('region',{name:'原题、我的答案与批改解析'})
  assert.ok((await left.boundingBox()).x<(await pad.boundingBox()).x)
  assert.match(await left.innerText(),/我的答案[\s\S]+批改解析/)
  if(process.env.STUDYLOOP_REVIEW_SCREEN) await p.screenshot({path:process.env.STUDYLOOP_REVIEW_SCREEN})
  await p.getByLabel('我的订正过程',{exact:true}).fill('第 2 题 · 补画一棵树')
  await p.getByLabel('心得与错误总结',{exact:true}).fill('先核对叶结点数')
  await p.getByLabel('订正状态',{exact:true}).selectOption('待复习')
  await p.getByLabel('下次复习日期').fill('2027-03-15')
  await p.getByLabel('上传订正图片').setInputFiles({name:'tree.png',mimeType:'image/png',buffer:await ink(p)})
  await p.getByAltText('tree.png').waitFor()
  await click(p,'手写')
  await draw(0)
  await click(p,'下一题')
  await p.waitForURL('**/degree?grading=**')
  await ready()
  assert.ok(!await hasInk())
  await click(p,'上一题')
  await p.waitForURL('**/tree?grading=**')
  await p.reload()
  await ready()
  assert.ok(await hasInk())
  assert.equal(await p.locator('.review-history').count(),0)
  assert.equal(await p.getByLabel('我的订正过程',{exact:true}).inputValue(),'第 2 题 · 补画一棵树')
  assert.equal(await p.getByLabel('心得与错误总结',{exact:true}).inputValue(),'先核对叶结点数')
  assert.equal(await p.getByLabel('订正状态',{exact:true}).inputValue(),'待复习')
  assert.equal(await p.getByLabel('下次复习日期').inputValue(),'2027-03-15')
  await p.getByAltText('tree.png').waitFor()
  await draw(160)
  await click(p,'保存订正')
  await p.getByText('订正历史 · 1 个版本',{exact:true}).waitFor()
  await p.reload()
  await ready()
  assert.ok(await hasInk())
  await click(p,'橡皮擦')
  await draw(0)
  await click(p,'保存订正')
  await p.getByText('订正历史 · 2 个版本',{exact:true}).waitFor()
  const check=await p.evaluate(async()=>{
    const name=(await indexedDB.databases()).find(d=>d.name.startsWith('StudyLoop-ink-trial-review-')).name
    const db=await new Promise(resolve=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result)})
    const tx=db.transaction(['state','images'])
    const workspace=tx.objectStore('state').get('workspace')
    const draft=tx.objectStore('state').get(['review-draft','ink-trial','tree'])
    const images=tx.objectStore('images').getAll()
    await new Promise(resolve=>{tx.oncomplete=resolve});db.close()
    const s=workspace.result
    return {draft:!!draft.result,strokes:s.corrections.map(c=>c.ink.strokes.length),
      rasters:s.corrections.map(c=>images.result.some(img=>img.id===c.ink.imageId && img.dataUrl.startsWith('data:image/png;'))),
      original:s.attempts[0].answers.tree.images.length,score:s.grades[0].results[1].score}
  })
  assert.deepEqual(check,{draft:false,strokes:[2,1],rasters:[true,true],original:0,score:2})
  await p.setViewportSize({width:390,height:780})
  await click(p,'收起材料')
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 && document.querySelector('.review-save').getBoundingClientRect().bottom<=innerHeight+1))
  assert.deepEqual(errors,[])
  assert.deepEqual(posted,[])
})
