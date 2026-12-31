import {visualChecks} from './visual-checks.mjs'
import assert from 'node:assert/strict'
import {chrome,site,url,saveSet,startGraph} from './v3-fixture.mjs'
import {lab} from './review-lab.mjs'
import {materialEnv} from './material-env.mjs'
import {mkdir,writeFile} from 'node:fs/promises'
const dir='.test-results/matrix'
await mkdir(dir,{recursive:true})
const db=materialEnv(),browser=await chrome()
const p=await site(browser,db)
const report=[],errors=[]
p.on('pageerror', e=>errors.push(e.message))
await p.emulateMedia({reducedMotion:'reduce',colorScheme:'light'})
const widths=[1440,1280,1024,760,375]
const choices=['neutral','white','black']
async function inspect(name, frame=p, page=p){
 const pop=name==='search'
 if(pop)await page.keyboard.press('Escape')
 for(const palette of choices)for(const scheme of ['light','dark']){
  await page.setViewportSize({width:1440,height:900})
  await frame.locator('.swatches [data-swatch='+palette+'] input').check()
  await frame.locator('html[data-palette='+palette+']').waitFor()
  const mode=frame.locator('.room-mode [aria-label='+(scheme==='light'?'白天':'夜晚')+']')
  if(await mode.isVisible()){
    await mode.click()
    await frame.locator('html[data-theme='+scheme+']').waitFor()
  }else if(await frame.locator('html').getAttribute('data-scheme')!==scheme){
    await frame.locator('.theme-switch').click()
  }
  await frame.locator('html[data-scheme='+scheme+']').waitFor()
  if(pop){
    await page.keyboard.press('Control+k')
    await frame.locator('.u046-in').waitFor()
  }
  for(const width of widths){
    await page.setViewportSize({width,height:width===375?812:900})
    await page.mouse.move(165,3)
    await frame.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})
    const issues=await frame.evaluate(visualChecks)
    const info=await frame.evaluate(()=>{
     const doc=document.documentElement
     const warnings=[]
     for(const el of document.querySelectorAll('.app *')){
      if(!el.getClientRects().length||el.closest('.sr-only,[inert],.katex,.ink-canvas'))continue
      const st=getComputedStyle(el),txt=el.innerText?.trim()||''
      const sel=el.tagName.toLowerCase()+'.'+el.classList.toString().split(' ').join('.')
      if(st.visibility==='hidden'||st.opacity==='0') continue
      if(el.clientWidth>3&&el.scrollWidth>el.clientWidth+1&&txt&&['clip','hidden'].includes(st.overflowX))warnings.push(sel+' '+txt.slice(0,26)+' '+el.scrollWidth+'>'+el.clientWidth)
     }
     return {palette:doc.dataset.palette,scheme:doc.dataset.scheme,width:innerWidth,actual:doc.scrollWidth,warnings}
    })
    if(info.palette!==palette||info.scheme!==scheme||info.width!==width)issues.push('unexpected mode or viewport')
    report.push({name,...info,issues})
    if(info.warnings.length||issues.length)console.log(name,palette,scheme,width,info.actual,info.warnings,issues)
    if(width===375||width===1440)await page.screenshot({path:dir+'/'+name+'-'+palette+'-'+scheme+'-'+width+'.png',animations:'disabled'})
  }
  if(pop)await page.keyboard.press('Escape')
 }
}
try{
 const result=await saveSet(db)
 // Exercise several cover stocks in one real catalog instead of a sparse placeholder shelf.
 for(const [id,name] of [['systems','计算机系统基础'],['structures','数据结构'],['circuits','数字逻辑'],['learning','深度学习'],['physics','大学物理']]){
   const extra=await saveSet(db,{schemaVersion:1,type:'QuestionSet',subject:{id,name},
     chapter:{id:'chapter-'+id,name:'基础概念'},section:{id:'section-'+id,name:'导论'},
     exam:{id:'exam-'+id,title:name+' · 章节练习',kind:'小节测验',
       questions:[{id:'q1',type:'short',points:5,prompt:'简述本章的主要概念。'}]}})
   assert.ok(extra.structuredContent?.url)
 }
 await startGraph(p,result.structuredContent.url)
 await inspect('attempt')
 for(const [i,route] of ['home','library','tasks','records','materials','atlas','results','wrongs','analysis','batch','import','protocol','settings','cloud'].entries()){
  await p.goto(url+'/#'+route)
  await p.locator('.app[data-page='+route+'] #main :is(h1,h2)').first().waitFor()
  await p.locator('.swatches [data-swatch='+choices[i%3]+']').click()
  await p.locator('html[data-palette='+choices[i%3]+']').waitFor()
  await inspect(route)
 }
 await p.goto(url+'/#home')
 await p.keyboard.press('Control+k')
 await p.locator('.u046-in').waitFor()
 await inspect('search')
 for(const id of ['choices','1','review']){
  await p.goto(url+'/?ink-demo='+id)
  await p.locator('canvas.ink-canvas').first().waitFor()
  await inspect('ink-'+id)
 }
 await p.goto(url+'/?ink-demo=review#print/ink-trial')
 await p.locator('.print-document').waitFor()
 await inspect('print')
 const l=await lab(browser,{mode:'panel'})
 try{
   await l.page.emulateMedia({reducedMotion:'reduce',colorScheme:'light'})
   await l.p.evaluate(()=>{location.hash='panel'})
   await l.p.locator('.app[data-page=panel]').waitFor()
   await inspect('panel',l.p,l.page)
   assert.ok(await l.p.evaluate(()=>['intervariable','jetbrainsmonovariable'].every(f=>
     [...document.styleSheets].some(sheet=>[...sheet.cssRules].some(rule=>rule.type===CSSRule.FONT_FACE_RULE&&
       rule.cssText.toLowerCase().includes(f)&&rule.cssText.includes('data:font/woff2'))))))
 }finally{await l.close()}
}finally{
 await writeFile(dir+'/report.json',JSON.stringify({report,errors},null,2))
 console.log(report.length,'views, errors:',errors)
 await browser.close()
 db.close()
}

assert.equal(report.length,21*choices.length*2*widths.length)
assert.deepEqual(errors,[])
assert.equal(report.filter(item=>item.issues.length||item.warnings.length).length,0)
