import { backupSchema, blankState, imageRefs, mergeBackup, now, sameRecord, version, type Backup, type State } from './model'
import { startPanel } from './bridge'
import { choiceDemo, inPanel, inkDemo, reviewDemo } from './reviewProtocol'
import type { Correction, ImageRef, Ink } from './model'
import { trialState } from './inkTrial'
import { seed } from './seed'

type ImageData = Backup['images'][number]
export let account = ''
export let singleImageSubmit = false
let databaseName = 'StudyLoop'
let changeEvent: BroadcastChannel | null = null

// Run before mounting. The first signed-in owner keeps this private Site's existing database.
export async function selectLibrary() {
  let channel = 'studyloop-change-v1'
  if (inPanel) {
    const data = await startPanel()
    account = data.account
    singleImageSubmit = data.singleImageSubmit === true
    databaseName = 'StudyLoop-Panel-' + account
    channel += '-panel-' + account
  } else if (import.meta.env.MODE === 'hosted') {
    const r = await fetch('/api/studyloop/desktop',{cache:'no-store',redirect:'error'})
    if (!r.ok) throw Error('登录后才能打开个人资料库。')
    const profile = await r.json()
    if (!/^[a-f0-9]{64}$/.test(profile.account)) throw Error('账号信息不可用。')
    account = profile.account
    singleImageSubmit = profile.singleImageSubmit === true
    const key = 'studyloop-original-account'
    if (!inkDemo && !localStorage.getItem(key)) localStorage.setItem(key,account)
    if (!inkDemo && localStorage.getItem(key) !== account) {
      databaseName += '-' + account
      channel += '-' + account
    }
  }
  if (inkDemo) {
    account = (reviewDemo ? 'ink-trial-review-' : choiceDemo ? 'ink-trial-choices-' : 'ink-trial-') + account
    databaseName = 'StudyLoop-' + account
    channel = 'studyloop-' + account
  }
  if (typeof BroadcastChannel !== 'undefined') changeEvent = new BroadcastChannel(channel)
}

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('state')
      request.result.createObjectStore('images', { keyPath: 'id' })
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('数据库正在升级，请关闭本站的其他标签页后刷新。'))
  })
}
let database: Promise<IDBDatabase> | undefined
const db = () => database ??= open()
export const subscribe = (fn: () => void) => {
  changeEvent?.addEventListener('message', fn)
  return () => changeEvent?.removeEventListener('message', fn)
}

export async function loadState(includeSeed = true): Promise<State> {
  const connection = await db()
  return new Promise((resolve, reject) => {
    const tx = connection.transaction('state', includeSeed ? 'readwrite' : 'readonly')
    const store = tx.objectStore('state')
    const request = store.get('workspace')
    let value: State
    request.onsuccess = () => {
      value = request.result ?? (includeSeed && !inPanel ? inkDemo ? trialState() : seed() : blankState())
      if (!request.result && includeSeed) store.put(value, 'workspace')
    }
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(tx.error)
  })
}

export async function updateState(transform: (state: State) => State, images: ImageData[] = [], remove: string[] = []): Promise<State> {
  const connection = await db()
  return new Promise((resolve, reject) => {
    const tx = connection.transaction(['state', 'images'], 'readwrite', { durability: 'strict' })
    const stateStore = tx.objectStore('state')
    const imageStore = tx.objectStore('images')
    const req = stateStore.get('workspace')
    let failure: unknown
    let value: State
    req.onsuccess = () => {
      try {
        const before:State=req.result ?? blankState()
        value = transform(before)
        // Only a matching, successfully committed correction consumes its local draft.
        // The version check protects a newer edit in a second tab. An image write
        // failure rolls back the draft removal with the rest of the transaction.
        for(const saved of value.corrections.slice(before.corrections.length)){
          const key=reviewKey(saved.attemptId,saved.questionId)
          const local=stateStore.get(key)
          local.onsuccess=()=>{if(local.result?.revision===saved.id)stateStore.delete(key)}
        }
        for (const image of images) {
          const prior = imageStore.get(image.id)
          prior.onsuccess = () => {
            if (!prior.result) imageStore.add(image)
            else if (prior.result.dataUrl !== image.dataUrl) {
              failure = Error('图片 ID 与本机记录冲突，已保留原图。')
              tx.abort()
            }
          }
        }
        if (remove.length) {
          const inUse = new Set(imageRefs(value).map(image=>image.id))
          for (const id of remove) if (!inUse.has(id)) imageStore.delete(id)
        }
        stateStore.put(value, 'workspace')
      } catch (error) {
        failure = error
        tx.abort()
      }
    }
    tx.oncomplete = () => {
      changeEvent?.postMessage('updated')
      resolve(value)
    }
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('保存失败，请检查浏览器存储空间。'))
  })
}

export type ReviewDraft = {
  revision:string; text:string; reflection:string; images:ImageRef[]; draft:Map<string,string>
  status:Correction['state']; remindAt:string; ink?:Ink
}
const reviewKey=(attemptId:string,questionId:string)=>['review-draft',attemptId,questionId]
export async function readReviewDraft(attemptId:string,questionId:string):Promise<ReviewDraft|undefined>{
  const connection=await db()
  return new Promise((resolve,reject)=>{
    const tx=connection.transaction('state')
    const request=tx.objectStore('state').get(reviewKey(attemptId,questionId))
    tx.oncomplete=()=>resolve(request.result)
    tx.onabort=()=>reject(tx.error)
  })
}
export async function writeReviewDraft(attemptId:string,questionId:string,entry:ReviewDraft):Promise<void>{
  const connection=await db()
  return new Promise((resolve,reject)=>{
    const tx=connection.transaction('state','readwrite',{durability:'strict'})
    tx.objectStore('state').put(entry,reviewKey(attemptId,questionId))
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
  })
}

// Local calculations have their own keys, outside both 'workspace' and 'images'.
// Account and preview databases are already separated by selectLibrary().
export async function readScratch(attemptId:string, questionId:string):Promise<Ink|undefined> {
  const connection=await db()
  return new Promise((resolve,reject)=>{
    const tx=connection.transaction('state')
    const request=tx.objectStore('state').get(['scratch',attemptId,questionId])
    tx.oncomplete=()=>resolve(request.result)
    tx.onabort=()=>reject(tx.error)
  })
}
export async function writeScratch(attemptId:string, questionId:string, {height,strokes}:Ink):Promise<void> {
  const connection=await db()
  return new Promise((resolve,reject)=>{
    const tx=connection.transaction('state','readwrite')
    tx.objectStore('state').put({height,strokes},['scratch',attemptId,questionId])
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
  })
}

export async function getImages(ids?: string[]): Promise<Map<string, string>> {
  const connection = await db()
  return new Promise((resolve, reject) => {
    const tx = connection.transaction('images')
    const store = tx.objectStore('images')
    const requests = ids ? [...new Set(ids)].map(id => store.get(id)) : [store.getAll()]
    tx.oncomplete = () => {
      const rows: ImageData[] = requests.flatMap(req => req.result ?? [])
      resolve(new Map(rows.map(row => [row.id, row.dataUrl])))
    }
    tx.onabort = () => reject(tx.error)
  })
}

export async function saveBackup(): Promise<Backup> {
  const connection = await db()
  return new Promise((resolve, reject) => {
    const tx = connection.transaction(['state', 'images'])
    const stateReq = tx.objectStore('state').get('workspace')
    const imageReq = tx.objectStore('images').getAll()
    tx.oncomplete = () => {
      try {
        const state: State = stateReq.result ?? blankState()
        const wanted = new Set(imageRefs(state).map(img => img.id))
        const images: ImageData[] = imageReq.result.filter((img: ImageData) => wanted.has(img.id))
        if (images.length !== wanted.size) throw new Error('有图片无法读出，无法生成完整备份。')
        resolve({ type: 'StudyLoopBackup', schemaVersion: version, exportedAt: now(), state, images })
      } catch (error) { reject(error) }
    }
    tx.onabort = () => reject(tx.error)
  })
}

export function parseBackup(value: unknown) {
  const backup = backupSchema.parse(value)
  const ids = new Set(backup.images.map(image => image.id))
  if (imageRefs(backup.state).some(img => !ids.has(img.id))) throw new Error('备份缺少答题或订正图片。')
  mergeBackup(blankState(), backup)
  return backup
}

export function previewRestore(current: State, backup: Backup) {
  const untouched = sameRecord(current, { ...seed(), theme: current.theme })
  return mergeBackup(untouched ? blankState() : current, backup)
}

export async function restoreBackup(backup: Backup) {
  const connection = await db()
  return new Promise<State>((resolve, reject) => {
    const tx = connection.transaction(['state', 'images'], 'readwrite', { durability: 'strict' })
    const stateStore = tx.objectStore('state')
    const imageStore = tx.objectStore('images')
    const current = stateStore.get('workspace')
    const imageQueries = backup.images.map(img => imageStore.get(img.id))
    let pending = imageQueries.length + 1
    let failure: unknown
    let state: State
    const check = () => {
      if (--pending) return
      try {
        state = previewRestore(current.result ?? blankState(), backup)
        for (const [index, img] of backup.images.entries()) {
          const existing = imageQueries[index].result
          if (existing && existing.dataUrl !== img.dataUrl) throw new Error(`图片 ${img.id} 同 ID 内容不同。`)
          if (!existing) imageStore.put(img)
        }
        stateStore.put(state, 'workspace')
      } catch (error) { failure = error; tx.abort() }
    }
    current.onsuccess = check
    for (const req of imageQueries) req.onsuccess = check
    tx.oncomplete = () => { changeEvent?.postMessage('updated'); resolve(state) }
    tx.onabort = () => reject(failure ?? tx.error)
  })
}

export async function readPicture(file: File) {
  if (!/^image\/(?:png|jpeg|webp|gif|avif)$/.test(file.type)) throw new Error(`${file.name}：请选择 PNG、JPEG、WebP、GIF 或 AVIF 图片。`)
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}：单张图片不能超过 20 MB。`)
  const bitmap = await createImageBitmap(file)
  bitmap.close()
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

