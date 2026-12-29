import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chrome,click,waitText,call,user,session,data} from './v3-fixture.mjs'
import {lab,attach,timed,verifyCopies} from './review-lab.mjs'
const out='.test-results/review'
const btn=(p,name)=>p.getByRole('button',{name,exact:true})
const copy='复制批改请求',retry='重试批改',sent='已请求批改，等待回执',failed='批改请求未完成'
const snap=async(l,name)=>l.page.screenshot({path:out+'/'+name+'.png',animations:'disabled'})
const unavailable=async l=>{
  assert.equal(await btn(l.p,copy).count(),0)
  assert.equal(l.list('ui/message').length,0)
  assert.equal(await l.p.getByText('答卷已同步',{exact:true}).count(),0)
}
const panel={mode:'panel'}
const count=(events,name)=>events.filter(e=>e.action===name).length
const peak=items=>Math.max(0,...items.map(a=>items.filter(b=>b.start<=a.start&&b.end>a.start).length))

test('交卷加速 · 实际 Worker 和浏览器、合成账号、模拟宿主',{timeout:210000},async t=>{
  await mkdir(out,{recursive:true})
  const browser=await chrome()
  t.after(()=>browser.close())
  const check=(name,options,fn)=>t.test(name,async()=>{
    const l=await lab(browser,options)
    try{await fn(l)}finally{await l.close()}
  })

  await check('纯选择与文字仅提交一次，回执后才出现可用的复制按钮',{delays:{submit:160}},async l=>{
    const stats=await timed(l,[])
    assert.equal(stats.readTx,0)
    assert.equal(stats.writes,'pending/ready')
    assert.equal(stats.concurrent,0)
    await snap(l,'site-ready')
  })
  await check('单张大图生成相同 JPEG，面板先提交再发消息，已接受不显示重复按钮',panel,async l=>{
    const stats=await timed(l,await attach(l,1))
    assert.equal(stats.inline,1)
    assert.equal(stats.readTx,1)
    assert.ok(stats.copyMs>0)
    assert.equal(stats.writes,'pending/sending/sent')
    assert.equal(await btn(l.p,retry).count(),0)
    assert.equal(l.list('ui/message')[0].request.content[2].mimeType,'image/jpeg')
    await snap(l,'panel-sent')
  })
  for(const mode of ['site','panel'])await check('旧服务未声明能力，单图仍分步提交 · '+mode,{mode,legacy:true},async l=>{
    const stats=await timed(l,await attach(l,1,false))
    assert.equal(stats.inline,0)
    assert.equal(l.list('upload').length,1)
    assert.equal(Object.hasOwn(l.list('submit')[0].request,'image'),false)
  })
  await check('大段中文与图片合计超限，保留原图副本并分步提交',{},async l=>{
    const files=await attach(l,1,false)
    await l.p.getByLabel('小问 b 答案',{exact:true}).fill('验'.repeat(200000))
    await waitText(l.p,'已自动保存')
    const stats=await timed(l,files)
    assert.equal(stats.inline,0)
    assert.equal(l.list('upload').length,1)
    assert.ok(Buffer.byteLength(JSON.stringify(l.list('submit')[0].request))>600000)
  })
  await check('随卷图片回执错号时不发消息，不显示成功，查询核验后才可手动发送',{
    ...panel,after:(e,r)=>{if(e.action==='submit')r._meta.studyloop.uploadedImageId='other-test-image'},
  },async l=>{
    const files=await attach(l,1,false)
    await l.submit()
    await waitText(l.p,failed)
    await unavailable(l)
    const previous=(await l.state()).attempt
    await click(l.p,'查询结果')
    await waitText(l.p,copy)
    assert.equal(l.list('ui/message').length,0)
    await click(l.p,'发送到当前聊天')
    await waitText(l.p,sent)
    const result=await verifyCopies(l,files)
    assert.equal(previous.delivery.gradingId,result.gradingId)
    assert.equal(l.list('ui/message').length,1)
    assert.equal(l.list('upload').length,0)
    assert.equal(l.list('submit').length,1)
  })
  await check('合并请求被拒时由用户重试原协议，保留答卷 ID 和批改 ID',{
    before:e=>e.request.image?{status:400,json:{error:'模拟旧服务拒绝合并'}}:undefined,
  },async l=>{
    const files=await attach(l,1,false)
    await l.submit()
    await waitText(l.p,failed)
    await unavailable(l)
    await click(l.p,retry)
    await waitText(l.p,copy)
    const result=await verifyCopies(l,files)
    const [first,second]=l.list('submit')
    assert.equal(first.request.attempt.id,result.id)
    assert.equal(second.request.gradingId,first.request.gradingId)
    assert.equal(first.request.image.imageId,l.list('upload')[0].request.imageId)
    assert.equal(second.request.image,undefined)
  })
  await check('12 张分四批，显示进度，先完成的回执不影响题号、小问和附件原序',{
    ...panel,delay:(e,events)=>e.action==='upload'?[230,130,85][(count(events,'upload')-1)%3]:50,
  },async l=>{
    const files=await attach(l,12,false)
    await l.submit()
    await l.p.getByText(/手写图已同步 [1-9] \/ 12 张/).waitFor()
    assert.equal(await l.p.getByRole('progressbar',{name:'手写图同步进度'}).getAttribute('max'),'12')
    await unavailable(l)
    await snap(l,'panel-progress')
    await waitText(l.p,sent)
    const {refs}=await verifyCopies(l,files)
    const stats=await l.p.evaluate(()=>window.reviewLog)
    assert.deepEqual(stats.reads.map(r=>r.count),[3,3,3,3])
    const uploads=l.list('upload')
    assert.equal(peak(uploads),3)
    assert.ok(uploads[2].end<uploads[0].end)
    assert.equal(l.list('ui/message').length,1)
    const parts=l.list('ui/message')[0].request.content.slice(1)
    assert.equal(parts.length,24)
    for(const [i,ref] of refs.entries()){
      const label=parts[i*2].text,img=parts[i*2+1],index=Number(ref.name.match(/\d+/)[0])
      assert.ok(label.includes('q4 小问 '+'abcd'[index%4]+' 手写图 '+ref.id+' 旋转 0°'))
      assert.ok('data:'+img.mimeType+';base64,'+img.data===files[index].copy)
    }
  })
  await check('部分失败等待本批全部结束，禁止提前复制和重试，重试保留 ID 和全部原图',{
    delay:(e,events)=>e.action==='upload'&&count(events,'upload')<=3?(count(events,'upload')===2?35:650):20,
    before:(e,events)=>e.action==='upload'&&events.filter(r=>r.action==='upload')[1]===e?{status:503,json:{error:'第二张模拟失败'}}:undefined,
  },async l=>{
    const files=await attach(l,5,false)
    await l.submit()
    await l.p.getByText(/正在等待本组回执/).waitFor()
    await unavailable(l)
    assert.equal(await btn(l.p,retry).count(),0)
    assert.ok(l.list('upload').some(e=>!e.end))
    await waitText(l.p,failed)
    await unavailable(l)
    assert.equal(l.list('upload').length,3)
    assert.ok(l.list('upload').every(e=>e.end))
    assert.equal(l.list('submit').length,0)
    const previous=(await l.state()).attempt
    assert.equal(previous.delivery.synced,false)
    await snap(l,'site-failed')
    await click(l.p,retry)
    await waitText(l.p,copy)
    const result=await verifyCopies(l,files)
    assert.equal(previous.id,result.id)
    assert.equal(previous.delivery.gradingId,result.gradingId)
    assert.equal(l.list('submit').length,1)
  })
  await check('模拟宿主回了错误图片编号，面板重试回退到串行并核对同 ID 图片',{
    ...panel,delays:{upload:85},after:(e,response,events)=>{
      if(e.action==='upload'&&events.filter(r=>r.action==='upload')[0]===e)response._meta.studyloop.imageId='wrong-id'
    },
  },async l=>{
    const files=await attach(l,5,false)
    await l.submit()
    await waitText(l.p,failed)
    await unavailable(l)
    assert.equal(l.list('submit').length,0)
    const n=l.list('upload').length
    await click(l.p,retry)
    await waitText(l.p,sent)
    assert.equal(peak(l.list('upload').slice(n)),1)
    assert.equal(l.list('ui/message').length,1)
    await verifyCopies(l,files)
  })
  await check('云端已写入但提交回执丢失，重新打开后核对原卷，不再上传或重复提交',{
    after:e=>e.action==='submit'?{status:503,json:{error:'模拟丢失交卷回执'}}:undefined,
  },async l=>{
    const files=await attach(l,5)
    await l.submit()
    await waitText(l.p,failed)
    await unavailable(l)
    const prev=(await l.state()).attempt
    await l.page.reload()
    await waitText(l.p,failed)
    await click(l.p,retry)
    await waitText(l.p,copy)
    const result=await verifyCopies(l,files)
    assert.equal(result.gradingId,prev.delivery.gradingId)
    assert.equal(l.list('upload').length,5)
    assert.equal(l.list('submit').length,1)
    assert.ok(l.list('read').length>=1)
  })
  await check('提交回执的 gradingId 错误，查询返回的同 ID 内容冲突时不发消息',{
    ...panel,after:(e,r)=>{
      if(e.action==='submit')r._meta.studyloop.gradingId='wrong-id'
      if(e.action==='read')r._meta.studyloop.attempt.answers.q4.parts.a.text='模拟不同答卷'
    },
  },async l=>{
    await attach(l,1,false)
    await l.submit()
    await waitText(l.p,failed)
    await unavailable(l)
    await click(l.p,retry)
    await l.p.getByText(/云端答卷与本机记录不符/).first().waitFor()
    await unavailable(l)
    assert.equal(l.list('submit').length,1)
    assert.equal(l.list('upload').length,0)
    assert.ok(l.list('submit')[0].request.image)
  })

  await check('宿主不开放发消息时保留真实手动路径，绝不显示为已发送',{...panel,canMessage:false},async l=>{
    await l.submit()
    await waitText(l.p,copy)
    await waitText(l.p,'答卷已同步')
    assert.equal(l.list('ui/message').length,0)
    assert.equal((await l.state()).attempt.delivery.phase,'ready')
  })
  await check('未读取到本地图片时不跳过、不提交，原答卷仍能恢复',{},async l=>{
    await attach(l,1,false)
    // Simulate an individual missing read, without deleting even the fixture original.
    await l.p.evaluate(()=>{
      const get=IDBObjectStore.prototype.get
      IDBObjectStore.prototype.get=function(key){
        return get.call(this,this.name==='images'?'no-such-test-image':key)
      }
    })
    await l.submit()
    await waitText(l.p,failed)
    await unavailable(l)
    assert.equal(l.list('upload').length,0)
    assert.equal(l.list('submit').length,0)
    assert.equal((await l.state()).images.length,1)
  })
  await check('无 ui/message 但提供原生备用接口时仅走一次备用发送',{...panel,canMessage:false},async l=>{
    await l.p.evaluate(()=>{
      window.followUps=[]
      window.openai={sendFollowUpMessage:async({prompt})=>{window.followUps.push(prompt);return {}}}
    })
    await l.submit()
    await waitText(l.p,sent)
    const {attempt}=await l.state()
    const messages=await l.p.evaluate(()=>window.followUps)
    assert.equal(messages.length,1)
    assert.ok(messages[0].includes('attemptId='+attempt.id)&&messages[0].includes('gradingId='+attempt.delivery.gradingId))
    assert.equal(l.list('ui/message').length,0)
  })
  await check('消息图片总量超限时只发编号，所有原图和批改副本仍完整',{
    ...panel,delays:{upload:45},
  },async l=>{
    const files=await attach(l,24,true)
    const size=files.reduce((n,img)=>n+img.copy.length,0)
    assert.ok(size>=550000,'fixture needs more than 550000 characters, got '+size)
    await l.submit()
    await waitText(l.p,sent)
    await verifyCopies(l,files)
    assert.equal(l.list('ui/message')[0].request.content.length,1)
    assert.equal(l.list('upload').length,files.length)
    assert.equal(peak(l.list('upload')),3)
  })
  await check('另一会话不能收消息、取卷或图，原来源可按同 ID 取卷',{...panel,toolSession:'other-test'},async l=>{
    const files=await attach(l,1,false)
    await l.submit()
    await waitText(l.p,copy)
    const {id,gradingId}=await verifyCopies(l,files)
    const ids={attemptId:id,gradingId}
    assert.equal(l.list('ui/message').length,0)
    assert.equal((await l.state()).attempt.delivery.blockedBySource,true)
    assert.equal(await btn(l.p,'发送到当前聊天').count(),0)
    assert.equal((await call(l.db,'get_studyloop_submission',ids,user,'other-test')).isError,true)
    assert.equal((await call(l.db,'get_studyloop_submission',ids,'other-owner',session)).isError,true)
    assert.equal((await call(l.db,'get_studyloop_submission',ids,user,session)).isError,false)
  })
  await check('工具调用缺少会话时不在消息中附图，原对话仍可读取所有图片',{...panel,toolSession:null},async l=>{
    const files=await attach(l,1,false)
    await l.submit()
    await waitText(l.p,sent)
    const {id,gradingId}=await verifyCopies(l,files)
    assert.deepEqual(l.list('ui/message')[0].request.content.map(c=>c.type),['text'])
    const full=await call(l.db,'get_studyloop_submission',{attemptId:id,gradingId})
    assert.ok(full.content.some(c=>c.type==='image'))
  })
  await check('交卷等待回执期间换到另一聊天，不向新目标发送',{...panel,delays:{submit:700}},async l=>{
    await l.submit()
    await l.p.getByText('正在核对答卷与图片…').waitFor()
    const other=await call(l.db,'open_studyloop',{examId:data.exam.id},user,'other-test')
    await l.page.evaluate(params=>frames[0].postMessage({jsonrpc:'2.0',method:'ui/notifications/tool-result',params},
      'https://studyloop-test.local'),other)
    await waitText(l.p,copy)
    assert.equal(l.list('ui/message').length,0)
    assert.equal(await btn(l.p,'发送到当前聊天').count(),0)
  })
  await check('明确拒收后重试只发同一编号，两面板同时操作只有一个能发消息',{
    ...panel,delays:{read:250,'ui/message':140},
    before:(e,events)=>e.action==='ui/message'&&count(events,e.action)===1?{isError:true}:undefined,
  },async l=>{
    const files=await attach(l,1,false)
    await l.submit()
    await waitText(l.p,failed)
    const previous=await l.state()
    assert.equal(previous.attempt.delivery.synced,true)
    await l.page.evaluate(()=>{
      const frame=document.createElement('iframe')
      frame.name='second'
      frame.src='https://studyloop-test.local/panel'
      document.body.appendChild(frame)
    })
    await l.page.frameLocator('iframe[name=second]').getByRole('button',{name:/进入答题|继续答题|重新答题|再答一次/}).first().waitFor()
    const other=l.page.frame({name:'second'})
    await other.evaluate(id=>location.hash='attempt/'+id,previous.attempt.id)
    await waitText(other,failed)
    await Promise.all([l.p,other].map(p=>btn(p,retry).evaluate(el=>el.click())))
    await waitText(l.p,sent)
    await waitText(other,sent)
    const messages=l.list('ui/message')
    assert.equal(messages.length,2)
    assert.equal(messages[0].request.content[0].text,messages[1].request.content[0].text)
    assert.equal(messages[1].request.content.length,1)
    assert.equal(l.list('read').length,2)
    assert.equal(l.list('upload').length,0)
    assert.ok(l.list('submit')[0].request.image)
    assert.equal(l.list('submit').length,1)
    await verifyCopies(l,files)
  })
  await check('35 秒未回消息不切换备用通道，查结果、刷新后都不重发',{
    ...panel,before:e=>e.action==='ui/message'?{drop:true}:undefined,
  },async l=>{
    await l.p.evaluate(()=>{
      window.duplicate=0
      window.openai={sendFollowUpMessage:async()=>{window.duplicate++}}
    })
    await l.submit()
    await l.p.getByText('发送结果待确认',{exact:true}).waitFor({timeout:43000})
    assert.equal(await l.p.evaluate(()=>window.duplicate),0)
    assert.equal(await btn(l.p,retry).count(),0)
    const {attempt}=await l.state()
    assert.equal(attempt.delivery.phase,'sending')
    assert.equal(attempt.delivery.synced,true)
    await click(l.p,'查询结果')
    await waitText(l.p,'还没有收到批改结果。')
    await snap(l,'panel-unknown')
    await l.page.reload()
    const p=l.page.frame({name:'panel'})
    await p.getByRole('button',{name:/进入答题|继续答题|重新答题|再答一次/}).first().waitFor()
    await p.evaluate(id=>location.hash='attempt/'+id,attempt.id)
    await waitText(p,'发送结果待确认')
    assert.equal(await btn(p,retry).count(),0)
    assert.equal(l.list('ui/message').length,1)
    assert.equal(l.list('submit').length,1)
  })
})
