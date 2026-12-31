import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'

export async function loadModule(t, input) {
  const dir = await mkdtemp(join(tmpdir(), 'studyloop-ai-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const bundle = await rolldown({ input, platform: 'neutral' })
  const outFile = join(dir, 'module.mjs')
  try { await bundle.write({ file: outFile, format: 'es' }) }
  finally { await bundle.close() }
  return import(pathToFileURL(outFile).href)
}

export function readWorkspace(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('StudyLoop')
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    try {
      const tx = db.transaction(['state', 'images'])
      const state = tx.objectStore('state').get('workspace')
      const images = tx.objectStore('images').getAll()
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error)
      })
      return { state: state.result, images: images.result }
    } finally { db.close() }
  })
}

// Hand-drawn "2 × 3 + 6 = 12" through InkPad's actual pointer and auto-save path.
export async function writeFormula(page) {
  const pad = page.locator('canvas.ink-canvas').first()
  await pad.waitFor()
  await page.waitForFunction(() => document.querySelector('canvas.ink-canvas')?.width > 1)
  await pad.scrollIntoViewIfNeeded()
  const box = await pad.boundingBox()
  const scale = Math.min(1, box.width / 390, box.height / 115)
  for (const path of [
    [[26,55],[33,42],[42,42],[49,49],[45,61],[35,73],[27,90],[51,87]],
    [[68,56],[91,78]],[[90,54],[67,78]],
    [[112,50],[123,43],[136,44],[140,52],[137,60],[123,66],[137,64],[143,75],[136,87],[119,91],[109,85]],
    [[167,71],[194,71]],[[179,58],[178,82]],
    [[227,47],[219,50],[209,65],[207,81],[216,92],[230,88],[232,77],[226,68],[216,70],[209,76]],
    [[253,60],[281,60]],[[254,74],[281,73]],
    [[300,56],[312,45],[309,88]],
    [[332,52],[344,44],[357,45],[365,55],[359,67],[344,80],[333,92],[366,89]],
  ]) {
    for (const [i, [x, y]] of path.entries()) {
      await page.mouse.move(box.x + x * scale, box.y + y * scale)
      if (i === 0) await page.mouse.down()
    }
    await page.mouse.up()
  }
  await page.getByText('已自动保存', { exact: true }).first().waitFor()
}
