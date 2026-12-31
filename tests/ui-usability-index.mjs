import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve('.test-results/ui-usability')
const metrics = async phase => JSON.parse(await readFile(root + '/' + phase + '/metrics.json', 'utf8'))
const [before,after] = await Promise.all(['before','after'].map(metrics))
const labels = {
  home:'学习首页', ai:'AI 出题与拍题', configuration:'就地配置', preview:'导入预览', start:'作答设置',
  submitted:'交卷之后', results:'评分明细', review:'订正与复练', 'graded-home':'最近试卷', library:'题库',
  wrongs:'错题本', analysis:'学习分析', tasks:'学习清单', records:'学习记录', materials:'资料库', atlas:'知识图谱',
}
const paths = {
  'home-ai':'首页进入 AI 出题', 'configure-and-resume':'配置并恢复同一份草稿', 'preview-to-attempt':'单卷预览进入答题',
  'submitted-to-grade-import':'交卷后打开批改导入', 'submitted-to-manual':'交卷后打开手动评分',
  'grade-to-review':'成绩进入首道失分题', 'graded-home-to-score':'已批改的最近试卷进入成绩',
}
const total = x=>x.click + x.input + x.confirm
const counts = x=>[x.click,x.input,x.confirm].join(' / ')
const table = Object.entries(paths).map(([key,label])=>{
  const a=before.counts[key],b=after.counts[key]
  return `<tr><th scope="row">${label}</th><td>${counts(a)}</td><td>${counts(b)}</td><td>${total(a)} → ${total(b)}</td></tr>`
}).join('')
const nav=Object.entries(labels).map(([id,name])=>`<a href="#${id}">${name}</a>`).join('')
const attachmentCases = [['sample','英文文件名'],['chinese','中文文件名'],['camera','相机文件名']]
const phoneLinks = []
for (const [id,label] of attachmentCases) {
  const src = 'phone/'+id+'-375.png'
  const image = await readFile(root+'/'+src)
  assert.equal(image.readUInt32BE(16),375)
  assert.equal(image.readUInt32BE(20),812)
  phoneLinks.push(`<a href="${src}">${label}</a>`)
}
const sections=[]
for (const [id,name] of Object.entries(labels)) {
  const grids=[]
  for(const width of [1280,375]){
    const filename=id+'-'+width+'.png'
    const figures=[]
    for(const [phase,stats,caption] of [['before',before,'修改前'],['after',after,'修改后']]){
      assert.ok(stats.shots.includes(filename),filename)
      const src=phase+'/'+filename
      const png=await readFile(root+'/'+src)
      assert.equal(png.readUInt32BE(16),width)
      assert.equal(png.readUInt32BE(20),width===375?812:900)
      figures.push(`<figure><figcaption>${caption} · ${width} px</figcaption><a href="${src}"><img loading="lazy" width="${width}" height="${width===375?812:900}" src="${src}" alt="${name}，${caption}，${width} 像素"></a></figure>`)
    }
    grids.push(`<div class="pair w${width}">${figures.join('')}</div>`)
  }
  if (id==='ai') grids.push(`<nav class="w375" aria-label="单张拍题首屏复测"><strong>单张拍题复测 · 375 × 812</strong>${phoneLinks.join('')}</nav>`)
  sections.push(`<section id="${id}"><h2>${name}<a href="#top">回到目录 ↑</a></h2>${grids.join('')}</section>`)
}
const page=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>StudyLoop 界面与操作对照</title><style>
:root{font:16px/1.6 system-ui,"Microsoft YaHei",sans-serif;color:#1e293b;background:#f7f9fc;--line:#d9e1ec;--link:#0062c4;--paper:#fff}
body{max-width:1560px;margin:auto;padding:20px clamp(12px,4vw,60px) 60px}h1,h2,th{font-weight:600}h1{font-size:clamp(23px,3vw,36px);margin-bottom:.4em}
a{color:var(--link);text-underline-offset:4px}nav{display:flex;flex-wrap:wrap;gap:8px 20px;margin:14px 0}
nav a,h2 a{padding:6px 0}h2 a{float:right;font-size:14px;font-weight:400}h2{font-size:22px;margin:0 0 12px}
table{border-collapse:collapse;font-variant-numeric:tabular-nums;background:var(--paper);width:100%;max-width:900px}
td,th{padding:9px 14px;text-align:left;border-bottom:1px solid var(--line)}td{white-space:nowrap}
section{margin-top:30px;border-top:1px solid var(--line);padding-top:20px}figure{margin:0;min-width:0}figcaption{padding:4px 0 8px;font-size:14px}
img{background:var(--paper);width:100%;height:auto;display:block;outline:1px solid var(--line)}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:20px}.w375{max-width:770px;margin:16px auto}
#mobile:checked~section .w1280,#desktop:checked~section .w375{display:none}
label{display:inline-block;padding:6px 12px 6px 3px;cursor:pointer}input{accent-color:var(--link)}
@media(max-width:720px){.pair{grid-template-columns:1fr}.w375{max-width:375px}td,th{font-size:12px;padding:6px 4px}}
@media(prefers-color-scheme:dark){:root{color:#e2e8f0;background:#0d1015;--paper:#151a22;--line:#344156;--link:#69baff}}
</style><body id="top"><h1>StudyLoop 界面与操作对照</h1>
<p>2026 年 12 月 31 日 · 托管版隔离浏览器 · 图论综合卷 · 16 个页面与状态，64 张对照截图，另附 3 张单图拍题首屏复测。点击图片可查看原图。</p>
<nav>${nav}</nav>
<p>每列依次为点击、输入、确认。返回计一次点击，每个字段或一批文件计一次输入。确认单独计数。</p>
<table><thead><tr><th>固定路径</th><th>修改前</th><th>修改后</th><th>总操作</th></tr></thead><tbody>${table}</tbody></table>
<p>原始基线按目标元素滚动，部分页面上缘有裁切或临时提示。改后首屏从页面顶部取景，预览与最近试卷定位到目标。两组使用相同数据与操作口径。</p>
<input id="both" type="radio" name="view" checked><label for="both">全部尺寸</label>
<input id="desktop" type="radio" name="view"><label for="desktop">桌面 1280</label>
<input id="mobile" type="radio" name="view"><label for="mobile">手机 375</label>
${sections.join('')}</body></html>`
await writeFile(root+'/index.html',page)
console.log(sections.length,'sections,',before.shots.length + after.shots.length,'comparison PNGs,',phoneLinks.length,'phone samples verified')
