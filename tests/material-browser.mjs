import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,readFile} from 'node:fs/promises'
import {unzipSync,strFromU8} from 'fflate'
import {url,chrome,site,click,saveSet,call,data,waitText} from './v3-fixture.mjs'
import {materialEnv} from './material-env.mjs'

test('正式导航上传三种原件、检索原文、引用与组卷、导出、删除、复查历史来源',async t=>{
  const db=materialEnv(),b=await chrome(),p=await site(b,db),errors=[]
  t.after(async()=>{await b.close();db.close()})
  const out='.test-results/materials';await mkdir(out,{recursive:true})
  const shot=async name=>{await p.screenshot({path:out+'/'+name+'.png',animations:'disabled',fullPage:true})}
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,160))})
  const file=name=>new URL('./fixtures/'+name,import.meta.url)
  const add=async(filename,title,kind,subject,chapter)=>{
    await click(p,'上传资料')
    await p.locator('dialog input[type=file]').setInputFiles({name:filename,mimeType:'application/octet-stream',buffer:await readFile(file(filename))})
    await p.locator('dialog .filename').waitFor()
    await p.getByLabel('资料名称').fill(title)
    await p.locator('dialog select').selectOption(kind)
    await p.getByLabel('科目',{exact:true}).fill(subject)
    await p.getByLabel('章节',{exact:true}).fill(chapter)
    await click(p,'添加到资料库')
    await p.locator('.viewer-title h2').filter({hasText:title}).waitFor({timeout:15000})
    await p.locator('.reader.loaded').waitFor()
  }
  const download=async name=>{
    const [d]=await Promise.all([p.waitForEvent('download'),click(p,name)])
    return readFile(await d.path())
  }
  try{
    await saveSet(db)
    await p.goto(url+'/#home')
    await p.getByRole('navigation',{name:'快捷导航'}).getByRole('link',{name:'资料库'}).click()
    await add('cache.png','缓存地址划分图解','笔记','计算机组成原理','存储系统')
    await p.locator('.reader img').waitFor()
    assert.deepEqual(await download('下载原件'),await readFile(file('cache.png')))
    await add('tree.docx','二叉树遍历专题','教材','数据结构','树与二叉树')
    assert.match(await p.locator('.word-sheet').innerText(),/先序遍历/)
    await click(p,'下一页')
    await p.locator('.word-sheet').filter({hasText:'中序遍历'}).waitFor()
    await add('graph.pdf','图论基础与通路','讲义',data.subject.name,data.chapter.name)
    const pdf=await p.locator('.reader canvas').getAttribute('aria-label')
    assert.match(pdf,/第 1 页/)
    await click(p,'下一页')
    await p.locator('.reader.loaded canvas[aria-label*="第 2 页"]').waitFor()
    await p.locator('.study-feedback .u435-t').first().waitFor({state:'detached'})
    await shot('library')
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
    await p.getByLabel('按分类筛选').selectOption('教材')
    await p.locator('.word-sheet').waitFor()
    await click(p,'清空筛选')
    const search=p.getByLabel('搜索资料')
    await search.fill('三角形')
    await p.locator('.snippet').filter({hasText:'第 2 页'}).waitFor()
    await p.locator('.reader.loaded canvas[aria-label*="第 2 页"]').waitFor()
    await click(p,'对话引用')
    await click(p,'复制引用请求')
    await waitText(p,'已复制，请到目标聊天粘贴发送。')
    const msg=await p.evaluate(()=>navigator.clipboard.readText())
    assert.match(msg,/read_studyloop_material/);assert.match(msg,/"position":2/)
    await click(p,'返回草稿')
    await p.getByLabel('改编后的完整题干').fill('在三角形 ABC 中，从 A 出发最多能按几种方向走完一圈？写出不同的顶点序列。')
    await shot('citation')
    await click(p,'保存试题草稿')
    await click(p,'用草稿组卷')
    await p.getByLabel('所属小节').selectOption(data.section.id)
    await click(p,'校验并预览')
    const citation=p.locator('.question-citation a').first()
    await citation.waitFor()
    const hash=await citation.getAttribute('href')
    assert.match(hash,/#materials\/[\da-f-]+\/2/)
    await click(p,'确认导入')
    await p.waitForURL('**/#library/**')
    await p.goto(url+'/'+hash);await p.reload()
    await p.locator('.reader.loaded canvas[aria-label*="第 2 页"]').waitFor()
    await click(p,'试题草稿 1')
    await p.locator('dialog .draft').filter({hasText:'三角形 ABC'}).waitFor()
    await click(p,'返回资料库')
    const zip=unzipSync(await download('导出全部')),index=JSON.parse(strFromU8(zip['资料索引.json']))
    assert.equal(index.entries.length,3);assert.equal(index.drafts.length,1)
    for(const e of index.entries)assert.deepEqual(Buffer.from(zip[e.path]),await readFile(file(e.filename)))
    assert.match(index.entries.find(e=>e.filename==='graph.pdf').parts[1].text,/三角形/)
    const id=hash.split('/')[1]
    const read=(await call(db,'read_studyloop_material',{id,position:2})).structuredContent
    assert.match(read.text,/三角形/)
    const paper=structuredClone(data)
    paper.exam.id='with-sources';paper.exam.questions[0].citations=[read.citationOptions[1]]
    const set=await saveSet(db,paper)
    await p.goto(url+set.structuredContent.path)
    await p.reload()
    await click(p,'进入答题')
    assert.equal(await p.locator('.question-citation a').first().getAttribute('href'),hash)
    await p.goto(url+'/'+hash)
    await p.locator('.reader.loaded').waitFor()
    await click(p,'删除资料');await click(p,'确认删除')
    // Deleting the open file returns to the collection. Reopen a remaining original.
    await p.locator('.file-row').filter({hasText:'二叉树遍历专题'}).click()
    await p.locator('.word-sheet').waitFor()
    assert.equal(db.files.size,2)
    await p.reload()
    await waitText(p,'找不到所引用的原件。可能已经删除，试卷上的出处仍会保留。')
    assert.deepEqual(errors,[])
  }catch(e){
    await shot('error')
    console.log('UI',p.url(),(await p.locator('body').innerText()).slice(-425),errors.slice(0,3))
    throw e
  }
})
