import { useEffect, useState } from 'react'
import { z } from 'zod'
import { ArrowDownToLine, BookOpen, Clipboard, Database, FileCode2, HardDrive, Monitor, Moon, Mountain, PanelTop, Sun, Upload } from 'lucide-react'
import { Swatches, type Appearance } from './design/Appearance'
import { useApp } from './context'
import { backupSchema, formatDate, formatError, gradeSchema, parseInput, questionSetSchema, submissionSchema, type Backup, type State } from './model'
import { copy, downloadJSON, stringify } from './export'
import { parseBackup, previewRestore, restoreBackup, saveBackup } from './storage'
import { analysisPrompt, gradingPrompt, markdownExample, protocols, questionPrompt, retryPrompt, summaryPrompt } from './protocol'
import { Badge, Notice } from './ui'

export function ProtocolPage() {
  const { toast, go } = useApp()
  const [index, setIndex] = useState(0)
  const protocol = protocols[index]
  const schema = [questionSetSchema, submissionSchema, gradeSchema][index]
  const copyIt = async (text: string) => {
    try { await copy(text); toast('已复制到剪贴板。') }
    catch (error) { toast(formatError(error), true) }
  }
  return <>
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　PROTOCOL</span><h1>AI 对接与格式协议</h1><p>通过复制和文件交换，把题库、答卷与 ChatGPT 接在一起。</p></div><button className="btn" onClick={() => go('import')}><Upload size={16} />去导入题目</button></div>
    <section className="card flow">
      <div className="tabs">{protocols.map((p, i) => <button key={p.title} className={index === i ? 'active' : ''} onClick={() => setIndex(i)}>{p.title}</button>)}</div>
      <div className="section-head"><div><h2>{protocol.purpose}</h2><p className="meta">{protocol.title} · Schema Version 1</p></div>
        <div className="actions"><button className="btn small" onClick={() => void copyIt(stringify(protocol.example))}><Clipboard size={15} />复制 JSON 模板</button>
          <button className="btn small" onClick={() => downloadJSON(protocol.title + '-v1.json', protocol.example)}><ArrowDownToLine size={15} />下载示例</button>
          <button className="btn small" onClick={() => downloadJSON(protocol.title + '-schema-v1.json', z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }))}>下载 JSON Schema</button></div>
      </div>
      <p>{protocol.fields}</p>
      <pre className="code-preview">{stringify(protocol.example)}</pre>
      {index === 0 && <details><summary>Markdown 导入格式</summary><div className="inset flow"><p>一份 Markdown 对应一份试卷。所有 ID 规则与 JSON 相同。带图试卷可使用 JSON 的 media 与 graph 字段，或在表单添加题图。</p><div><button className="btn small" onClick={() => void copyIt(markdownExample)}><Clipboard size={15} />复制 Markdown 模板</button></div><pre className="code-preview">{markdownExample}</pre></div></details>}
    </section>
    <section className="card flow"><div className="section-head"><h2>可直接复制的 AI 提示词</h2><FileCode2 size={19} className="muted" /></div>
      {([
        ['AI 出题提示词', questionPrompt], ['AI 批改提示词', gradingPrompt], ['AI 错题分析提示词', analysisPrompt],
        ['AI 专项强化训练提示词', retryPrompt], ['AI 阶段性学习总结提示词', summaryPrompt],
      ] as const).map(([title, prompt]) => <details className="prompt-item" key={title}><summary>{title}</summary><div className="inset flow"><p className="prompt-text">{prompt}</p><div><button className="btn" onClick={() => void copyIt(prompt)}><Clipboard size={16} />复制提示词</button></div></div></details>)}
    </section>
  </>
}

export function SettingsPage({appearance}:{appearance:Appearance}) {
  const { state, apply, setState, toast } = useApp()
  const [backup, setBackup] = useState<Backup>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [space, setSpace] = useState('')
  const [selectedTheme, setSelectedTheme] = useState(state.theme)
  useEffect(() => setSelectedTheme(state.theme), [state.theme])
  async function run(task: () => Promise<void>) {
    setBusy(true); setFailure('')
    try { await task() } catch (error) { setFailure(formatError(error)) }
    finally { setBusy(false) }
  }
  async function choose(file?: File) {
    setBackup(undefined)
    if (!file) return
    await run(async () => {
      const draft = parseBackup(parseInput(await file.text()))
      previewRestore(state, draft)
      setBackup(draft)
    })
  }
  async function changeTheme(theme: State['theme']) {
    setSelectedTheme(theme)
    await run(async () => {
      try { await apply(s => ({ ...s, theme })) }
      catch (error) { setSelectedTheme(state.theme); throw error }
    })
  }
  return <>
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　PREFERENCES</span><h1>设置与备份</h1><p>管理显示主题和本地学习数据。</p></div></div>
    <section className="card flow theme-inspector"><div className="section-head"><h2>外观</h2><Sun size={19} className="muted" /></div>
      <h3>配色方案</h3>
      <Swatches full palette={appearance.palette} choose={appearance.choose}/>
      <h3>显示模式</h3>
      <div className="mode-options three">
        {([{ key: 'light', name: '浅色模式', icon: Sun }, { key: 'dark', name: '深色模式', icon: Moon }, { key: 'system', name: '跟随系统', icon: Monitor }] as const).map(({ key, name, icon: Icon }) =>
          <label className={selectedTheme === key ? 'on' : ''} key={key}><input type="radio" name="theme" checked={selectedTheme === key} onChange={() => void changeTheme(key)} /><Icon size={18} /><strong>{name}</strong></label>)}
      </div>
      <h3>首页背景</h3>
      <div className="mode-options">
        <label className={appearance.scene?'on':''}><input type="radio" name="scene" checked={appearance.scene} onChange={()=>appearance.illustrate(true)}/><Mountain size={18}/>山水插画</label>
        <label className={!appearance.scene?'on':''}><input type="radio" name="scene" checked={!appearance.scene} onChange={()=>appearance.illustrate(false)}/><PanelTop size={18}/>纯色留白</label>
      </div>
      <p className="meta">配色和首页背景保存在当前浏览器中。顶部可随时切换配色和昼夜模式。</p>
    </section>
    <section className="card flow">
      <div className="section-head"><div><h2>备份与恢复</h2><p className="meta">答卷、批改、订正、图片和深浅色模式均包含在备份中。</p></div><Database size={19} className="muted" /></div>
      <div className="actions wrap">
        <button className="btn primary" disabled={busy} onClick={() => void run(async () => {
          const snapshot = backupSchema.parse(await saveBackup())
          downloadJSON('StudyLoop-Backup-' + snapshot.exportedAt.slice(0, 10) + '.json', snapshot)
          toast('已导出完整备份。')
        })}><ArrowDownToLine size={16} />下载完整备份</button>
        <label className="btn file-button"><Upload size={16} />选择备份文件<input type="file" accept=".json" aria-label="选择备份文件" disabled={busy} onChange={e => { void choose(e.target.files?.[0]); e.target.value = '' }} /></label>
      </div>
      <Notice kind="error" message={failure} />
      {backup && <section className="part flow" aria-label="备份恢复预览">
        <div className="toolbar"><div><strong>备份校验通过</strong><p className="meta">{formatDate(backup.exportedAt)} · Schema Version {backup.schemaVersion}</p></div><Badge tone="teal">可合并</Badge></div>
        <div className="badges"><Badge>{backup.state.subjects.length} 科</Badge><Badge>{backup.state.papers.length} 份试卷</Badge><Badge>{backup.state.attempts.length} 份答卷</Badge><Badge>{backup.state.grades.length} 次批改</Badge><Badge>{backup.state.corrections.length} 个订正版本</Badge><Badge>{backup.images.length} 张答题及订正图片</Badge></div>
        <p className="muted">新记录会合并进当前题库。遇到同 ID 且内容不同的记录，恢复会停止。</p>
        <div className="actions"><button className="btn primary" disabled={busy} onClick={() => void run(async () => {
          const restored = await restoreBackup(backup)
          setState(restored); setBackup(undefined); toast('备份恢复成功。')
        })}>确认恢复</button><button className="btn" onClick={() => setBackup(undefined)}>取消</button></div>
      </section>}
    </section>
    <section className="card flow">
      <div className="section-head"><h2>本地存储</h2><HardDrive size={19} className="muted" /></div>
      <p>学习数据和图片保存在当前浏览器配置、当前站点地址的 IndexedDB 中。换浏览器、换设备或换端口时，可以用备份文件迁移。清除站点数据或结束无痕会话会清除对应副本。</p>
      <p>导出包含你的答案与手写图。需要 ChatGPT 读取图片时，可以把答卷 PDF 或 ZIP 发到批改对话。</p>
      <div className="actions wrap"><button className="btn" onClick={() => void run(async () => {
        if (!navigator.storage?.estimate) throw new Error('当前浏览器不支持存储空间查询。')
        const { usage, quota } = await navigator.storage.estimate()
        setSpace(`当前站点已用 ${((usage ?? 0) / 1048576).toFixed(2)} MB，可用配额约 ${Math.round((quota ?? 0) / 1048576)} MB。`)
      })}><Database size={16} />查看存储用量</button>
      <button className="btn" onClick={() => void run(async () => {
        const granted = await navigator.storage?.persist?.()
        setSpace(granted ? '浏览器已授予持久存储权限。请继续利用备份迁移或恢复。' : '浏览器未授予持久存储权限。已有数据仍在本站存储中。')
      })}><BookOpen size={16} />请求持久存储</button></div>
      <Notice message={space} />
    </section>
  </>
}
