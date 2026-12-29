import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { readFile, access } from 'node:fs/promises'
import {resolve} from 'node:path'
import { chromium } from 'playwright-core'
import worker from '../hosted-dist/server/index.js'

export const url='https://studyloop-test.local'
export const user='v3-private-test'
export const session='v3-math-test'
export const data={
  type:'QuestionSet',schemaVersion:1,subject:{id:'discrete-math',name:'离散数学'},
  chapter:{id:'graphs-10',name:'第10章 图论'},section:{id:'graphs-102',name:'10.2 图的术语'},
  exam:{id:'v3-graph-sheet',title:'图论 · 综合分析',minutes:30,kind:'综合考试',questions:[
    {id:'q1',type:'single',prompt:'一条无向边对图的总度数贡献多少？',points:2,options:[{id:'A',text:'1'},{id:'B',text:'2'}]},
    {id:'q2',type:'short',points:3,prompt:'说明握手定理。'},
    {id:'q3',type:'blank',points:2,prompt:'简单图的最小度可以是多少？'},
    {id:'q4',type:'composite',points:20,tags:['通路与回路'],
      prompt:'## 无向连通图的通路与回路\n\n给定如下无向简单图 $G$，顶点依次为 $a,b,c,d,e,f$。每条连线代表一条边，边的交点不表示新的顶点。请根据图示完成四个小问，并说明理由。',
      graph:{caption:'图 G　外圈为六边形，三条对角线经过中心',nodes:[
        ['a',30,9],['b',70,9],['c',90,50],['d',70,91],['e',30,91],['f',10,50]
      ].map(([id,x,y])=>({id,label:id,x,y})),edges:['ab','bc','cd','de','ef','fa','ad','be','cf'].map(([from,to])=>({from,to}))},
      parts:[
        {id:'a',prompt:'求图中各个顶点的度数，并求边的总数。',points:4,answer:'每个顶点的度均为 3，边数为 9。'},
        {id:'b',prompt:'判断图 $G$ 是否有欧拉回路，并说明理由。',points:5},
        {id:'c',prompt:'判断图 $G$ 是否有哈密顿回路。若有，请写出一个具体回路。',points:5},
        {id:'d',prompt:'图 $G$ 能否画在平面上，使任意两条边只在公共端点相交？请论证。',points:6},
      ]},
    {id:'q5',type:'proof',points:5,prompt:'证明奇度顶点的个数为偶数。'}
  ]}
}
export const baseline = await readFile(new URL('../drizzle/0000_studyloop_imports.sql',import.meta.url),'utf8')
export const migration = await readFile(new URL('../drizzle/0001_studyloop_review.sql',import.meta.url),'utf8')
export const changes=(await Promise.all(JSON.parse(await readFile(new URL('../drizzle/meta/_journal.json',import.meta.url),'utf8')).entries.slice(2).map(e=>readFile(new URL('../drizzle/'+e.tag+'.sql',import.meta.url),'utf8')))).join('\n')
export function database(name=':memory:', initialize=true) {
  const store=new DatabaseSync(name)
  if(initialize) store.exec(baseline+'\n'+migration+'\n'+changes)
  const env={DB:{
    prepare:sql=>({bind:(...params)=>({
      first:async()=>store.prepare(sql).get(...params)??null,
      all:async()=>({results:store.prepare(sql).all(...params)}),
      runBatch:()=>({results:store.prepare(sql).all(...params)}),
    })}),
    async batch(statements){
      store.exec('BEGIN IMMEDIATE')
      try{const rows=statements.map(s=>s.runBatch());store.exec('COMMIT');return rows}
      catch(error){store.exec('ROLLBACK');throw error}
    }
  }}
  return {store,env, close:()=>store.close()}
}
export async function rpc(db,method,params={},owner=user,sessionId=session,modern=true) {
  const meta={...(sessionId?{'openai/session':sessionId}:{}),...(modern?{'io.modelcontextprotocol/protocolVersion':'2026-07-28'}:{})}
  const response=await worker.fetch(new Request(url+'/mcp',{method:'POST',headers:{'Content-Type':'application/json',...(owner?{'oai-authenticated-user-id':owner}:{})},
    body:JSON.stringify({jsonrpc:'2.0',id:10,method,params:{_meta:meta,...params}})}),db.env)
  const message=await response.json()
  if(message.error) throw Error(message.error.message)
  return message.result
}
export const call=(db,name,args,owner=user,sessionId=session)=>rpc(db,'tools/call',{name,arguments:args},owner,sessionId)
export const saveSet=(db,set=data,sessionId=session)=>call(db,'import_question_set',{questionSet:set},user,sessionId)
export const accountFor=owner=>createHash('sha256').update('studyloop-v1:'+owner).digest('hex')
export const workspace=(db,request,owner=user,sessionId=session)=>call(db,'studyloop_workspace',{account:accountFor(owner),request},owner,sessionId)
export async function chrome({headless=true}={}){
  for(const path of [process.env.STUDYLOOP_CHROME,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean)){
    try{await access(path)}catch{continue}
    return chromium.launch({headless,executablePath:path,downloadsPath:resolve('.test-results/downloads'),timeout:18000})
  }
  throw Error('Chromium missing')
}
export async function site(browser,db,intercept,owner=user) {
  const context=await browser.newContext({viewport:{width:1440,height:900},permissions:['clipboard-read','clipboard-write'],locale:'zh-CN'})
  await context.route(url+'/**',async route=>{
    const req=route.request()
    if(intercept && await intercept(route,req))return
    const headers=new Headers(req.headers())
    headers.set('oai-authenticated-user-id',owner)
    const r=await worker.fetch(new Request(req.url(),{method:req.method(),headers,body:req.postDataBuffer()}),db.env)
    await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())})
  })
  const page=await context.newPage()
  page.setDefaultTimeout(8500)
  return page
}
export const click=(page,name)=>page.getByRole('button',{name,exact:true}).click()
export const waitText=(page,text)=>page.getByText(text,{exact:true}).first().waitFor()
export async function startGraph(page,link){
  await page.goto(link)
  await click(page,'进入答题')
  await page.getByRole('button',{name:/第 4 题，/}).click()
  await click(page,'键盘')
  await page.getByLabel('小问 a 答案',{exact:true}).waitFor()
}
export { worker }

// Diagnostic stylus strokes, not user material.
export async function ink(page) {
  const data=await page.evaluate(()=>{
    const c=document.createElement('canvas')
    c.width=430;c.height=150
    const pen=c.getContext('2d')
    pen.fillStyle='white';pen.fillRect(0,0,c.width,c.height)
    pen.strokeStyle='#222937';pen.lineWidth=4;pen.lineCap='round';pen.lineJoin='round'
    const paths=[
      [[26,55],[33,42],[42,42],[49,49],[45,61],[35,73],[27,90],[51,87]],
      [[68,56],[91,78]],[[90,54],[67,78]],
      [[112,50],[123,43],[136,44],[140,52],[137,60],[123,66],[137,64],[143,75],[136,87],[119,91],[109,85]],
      [[167,71],[194,71]],[[179,58],[178,82]],
      [[227,47],[219,50],[209,65],[207,81],[216,92],[230,88],[232,77],[226,68],[216,70],[209,76]],
      [[253,60],[281,60]],[[254,74],[281,73]],
      [[300,56],[312,45],[309,88]],
      [[332,52],[344,44],[357,45],[365,55],[359,67],[344,80],[333,92],[366,89]]
    ]
    for(const path of paths){pen.beginPath();for(const [x,y] of path)pen.lineTo(x,y);pen.stroke()}
    return c.toDataURL('image/png')
  })
  return Buffer.from(data.split(',')[1],'base64')
}
