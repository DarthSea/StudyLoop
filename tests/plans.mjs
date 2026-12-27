import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {database,saveSet,data,call,chrome,site,url,user,session,click,worker,accountFor} from './v3-fixture.mjs'
const out='.test-results/plans'
const due=new Date().toLocaleDateString('sv-SE')
const list=(db,owner=user,args={})=>call(db,'list_studyloop_tasks',args,owner).then(r=>r.structuredContent.tasks)
const plan=(db,args,owner=user,s=session)=>call(db,'save_studyloop_task',args,owner,s)
const preview={action:'preview',title:'巩固握手定理',due,priority:'高',minutes:25,examId:data.exam.id}
export async function create(db,input=preview){
  const a=await plan(db,input)
  assert.equal(a.isError,false,a.content?.[0].text)
  const c={action:'confirm',previewId:a.structuredContent.previewId}
  const b=await plan(db,c)
  assert.equal(b.isError,false,b.content?.[0].text)
  return b.structuredContent.task
}
test('任务：双阶段确认、账户与来源隔离、过期、并发检查和重复提交',async t=>{
  const db=database();t.after(db.close)
  await saveSet(db)
  assert.equal((await plan(db,preview,'other')).isError,true)
  const a=await plan(db,preview),confirm={action:'confirm',previewId:a.structuredContent.previewId}
  assert.equal((await list(db)).length,0)
  assert.equal((await plan(db,confirm,'other')).isError,true)
  assert.equal((await plan(db,confirm,user,'another')).isError,true)
  assert.equal((await plan(db,confirm,user,null)).isError,true)
  const task=(await plan(db,confirm)).structuredContent.task
  assert.equal(task.sourceMatch,'current')
  assert.equal(task.chapterName,data.chapter.name)
  assert.equal((await plan(db,confirm)).structuredContent.task.taskId,task.taskId)
  assert.equal((await list(db,'other')).length,0)
  assert.equal((await list(db)).length,1)
  const edit={action:'preview',taskId:task.taskId,expectedVersion:1,minutes:30}
  const pending=(await plan(db,edit)).structuredContent
  const saved=await create(db,{...edit,minutes:45})
  assert.equal(saved.minutes,45)
  assert.equal((await plan(db,{action:'confirm',previewId:pending.previewId})).isError,true)
  const row=(await plan(db,{...preview,title:'过期'})).structuredContent
  db.store.prepare('UPDATE studyloop_plan_previews SET expires_at=? WHERE preview_id=?').run('2000-01-01T00:00:00.000Z',row.previewId)
  assert.equal((await plan(db,{action:'confirm',previewId:row.previewId})).isError,true)
  for(const [who,origin,account,status] of [['',url,accountFor(user),401],[user,'https://unrelated.invalid',accountFor(user),403],[user,url,accountFor('other'),403]]){
    const r=await worker.fetch(new Request(url+'/api/studyloop/tasks',{method:'POST',headers:{'Content-Type':'application/json','oai-authenticated-user-id':who,'x-studyloop-account':account,origin},body:JSON.stringify({action:'list',data:{}})}),db.env)
    assert.equal(r.status,status)
  }
})
test('入口→云端计划→试卷→交卷→批改→刷新，另一个同卷计划保持待办', {timeout:55000},async t=>{
  const db=database();t.after(db.close)
  const b=await chrome();t.after(()=>b.close())
  await mkdir(out,{recursive:true})
  await saveSet(db)
  const task=await create(db)
  await create(db,{...preview,title:'用图论知识完成综合题',priority:'中',minutes:30})
  await create(db,{action:'preview',title:'整理离散数学笔记',due,subjectId:'discrete-math',minutes:15,status:'已完成'})
  const p=await site(b,db),errors=[]
  p.on('pageerror',e=>{console.log(e.message.slice(0,190));errors.push(e.message)})
  const shot=async name=>{
    await p.evaluate(()=>document.fonts.ready)
    await p.screenshot({path:out+'/'+name+'.png',animations:'disabled',fullPage:true})
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  }
  try{
    await p.goto(url+'/#home')
    await p.getByRole('navigation',{name:'快捷导航'}).getByRole('link',{name:'今日任务'}).click()
    await p.locator('.plan-item').first().waitFor()
    const row=p.locator('.plan-item').filter({hasText:preview.title})
    await row.getByText('开始练习').waitFor()
    await shot('tasks')
    await click(p,'新建任务')
    await p.getByLabel('任务名称').fill('检查证明中的条件')
    await p.getByRole('combobox',{name:'关联试卷'}).selectOption(data.exam.id)
    await p.locator('.field-button').click()
    await p.locator('.u431-d[aria-selected=true]').press('ArrowRight')
    await click(p,'加入清单')
    const added=p.locator('.plan-item').filter({hasText:'检查证明中的条件'})
    await added.waitFor()
    await click(p,'调整任务 检查证明中的条件')
    await p.getByLabel('预计时长（分钟）').fill('35');await click(p,'保存调整')
    await added.getByText('35 分钟').waitFor()
    await click(p,'归档任务 检查证明中的条件');await click(p,'确认')
    await p.locator('.planner .seg').getByText('已归档').click()
    await click(p,'恢复任务 检查证明中的条件');await click(p,'确认')
    await p.goto(url+'/#tasks/'+task.taskId)
    await p.reload()
    await row.getByText('开始练习').waitFor()
    await p.setViewportSize({width:375,height:812})
    await click(p,'切换浅色或深色模式')
    await shot('tasks-mobile')
    await p.setViewportSize({width:1440,height:900})
    await row.getByText('开始练习').click()
    await click(p,'进入答题')
    await click(p,'交卷');await click(p,'确认交卷')
    await p.waitForFunction(()=>!!document.querySelector('.exam-sheet.submitted'))
    let a
    for(let i=0;i<40&&!a;i++){
      a=db.store.prepare('SELECT * FROM studyloop_submissions').get()
      if(!a)await p.waitForTimeout(100)
    }
    assert.ok(a)
    assert.equal((await list(db)).find(r=>r.taskId===task.taskId).attemptId,a.attempt_id)
    const grade={type:'GradingResult',schemaVersion:1,subjectId:data.subject.id,examId:data.exam.id,attemptId:a.attempt_id,gradingId:a.grading_id,
      results:JSON.parse(a.payload).snapshot.exam.questions.map(q=>({questionId:q.id,score:0,parts:q.parts.map(p=>({id:p.id,score:0}))}))}
    const saved=await call(db,'save_studyloop_grade',{grade})
    assert.equal(saved.isError,false,saved.content[0].text)
    await p.goto(url+'/#tasks');await p.reload()
    await row.getByText('已批改').waitFor()
    const final=await list(db)
    assert.equal(final.filter(r=>r.status==='已批改').length,1)
    assert.equal(final.find(r=>r.title==='用图论知识完成综合题').status,'待办')
    await row.getByRole('checkbox').click();await click(p,'确认')
    await row.getByText('开始练习').waitFor()
    assert.equal((await list(db)).find(r=>r.taskId===task.taskId).status,'待办')
    assert.equal(db.store.prepare('SELECT count(*) AS n FROM studyloop_grades').get().n,1)
    assert.deepEqual(errors,[])
  }catch(e){await p.screenshot({path:out+'/error.png'});throw e}
})
