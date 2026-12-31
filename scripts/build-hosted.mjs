import { build } from 'vite'
import { rolldown } from 'rolldown'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'

const output = resolve(process.argv[2] || 'dist')
const web = await mkdtemp(join(tmpdir(), 'studyloop-ui-'))
const moduleId = '\0studyloop-hosted-entry'
const types = {
  '.jpg': 'image/jpeg',
  '.mjs':'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
}

async function collect(directory, prefix = '') {
  const assets = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const key = prefix + '/' + entry.name
    const path = join(directory, entry.name)
    if (entry.isDirectory()) assets.push(...await collect(path, key))
    else if (entry.isFile()) assets.push([key, [types[extname(entry.name)] ?? 'application/octet-stream', (await readFile(path)).toString('base64')]])
  }
  return assets
}
// All MCP App assets travel in the resource. No cookies, site iframe, or network allowlist.
async function buildPanel() {
  const { output } = await build({
    configFile: false, mode:'panel', publicDir:false,
    plugins:[{
      name:'studyloop-panel-assets',enforce:'pre',
      transform(source,id) {
        if (id.endsWith('/katex.min.css')) return source.replace(/,url\([^)]+\.woff\) format\("woff"\),url\([^)]+\.ttf\) format\("truetype"\)/g,'')
        if (id.endsWith('/src/style.css')) return source.replaceAll("url('./reading.jpg')",'none')
      },
      resolveId(name) { if (name==='./seed') return '\0panel-empty' },
      load(id) { if (id==='\0panel-empty') return 'export const seed=()=>({subjects:[],chapters:[],sections:[],papers:[],attempts:[],grades:[],corrections:[],theme:"system"})' },
    }],
    build: {
      write:false, assetsInlineLimit:Number.MAX_SAFE_INTEGER, cssCodeSplit:false,
      rolldownOptions:{ input:resolve('src/main.tsx'), output:{format:'iife',codeSplitting:false} },
    },
  })
  const js=output.find(o=>o.type==='chunk' && o.isEntry)
  const css=output.find(o=>o.fileName.endsWith('.css'))
  if (!js || !css || output.length!==2) throw Error('Unexpected panel assets')
  const page='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>StudyLoop · 答题</title><style>'
    +css.source+'</style></head><body><div id="root"></div><script>'+js.code.replace(/<\/script/gi,'<\\/script')+'</script></body></html>'
  if (!page.includes('ui/initialize') || !page.includes('ui/message') || page.includes('demo-recurrence')) throw Error('Invalid MCP resource')
  console.log('MCP App HTML bytes:',Buffer.byteLength(page))
  return page
}

try {
  const panel = await buildPanel()
  await build({ mode: 'hosted', build: { outDir: web, emptyOutDir: true },
    plugins:[{
      name:'studyloop-woff2',enforce:'pre',
      transform(source,id){
        // Match the panel's WOFF2 delivery. Keep every KaTeX font family and weight.
        if(id.endsWith('/katex.min.css'))return source.replace(/,url\([^)]+\.woff\) format\("woff"\),url\([^)]+\.ttf\) format\("truetype"\)/g,'')
      },
    }]
  })
  const entries = Object.fromEntries(await collect(web))
  const bundle = await rolldown({
    input: 'studyloop-hosted-entry',
    platform: 'neutral',
    plugins: [{
      name: 'studyloop-hosted-assets',
      resolveId(source) { if (source === 'studyloop-hosted-entry') return moduleId },
      load(source) {
        if (source !== moduleId) return
        return `
          import { makeWorker } from ${JSON.stringify(resolve('worker/studyloop.ts').replaceAll('\\', '/'))}
          const assets = ${JSON.stringify(entries)}
          export default makeWorker(request => {
            if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
            const path = new URL(request.url).pathname;
            const name = path === '/' ? '/index.html' : path;
            if (!Object.hasOwn(assets, name)) return new Response('Not found', { status: 404 });
            const [type, body] = assets[name];
            const headers = {
              'Content-Type': type,
              'Cache-Control': name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'private, no-cache',
              'X-Content-Type-Options': 'nosniff',
              'Content-Security-Policy': "default-src 'self'; connect-src 'self' http://127.0.0.1:* https://api.deepseek.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'self'"
            };
            return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(body), c => c.charCodeAt(0)), { headers });
          }, () => ${JSON.stringify(panel)});
        `
      },
    }],
  })
  await mkdir(join(output, 'server'), { recursive: true })
  await bundle.write({ file: join(output, 'server', 'index.js'), format: 'es', codeSplitting: false, minify: true })
  await bundle.close()
  const manifest = await readFile('.openai/hosting.json', 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if (manifest) {
    await mkdir(join(output, '.openai'), { recursive: true })
    await writeFile(join(output, '.openai', 'hosting.json'), manifest)
  }
  console.log(`StudyLoop Worker built: ${join(output, 'server', 'index.js')}`)
} finally {
  await rm(web, { recursive: true, force: true })
}

