import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { z } from 'zod'
import { ArrowDownToLine, BookOpen, Clipboard, Cpu, Database, Eye, FileCode2, HardDrive, Monitor, Moon, Mountain, PanelTop, Sparkles, Sun, Upload } from 'lucide-react'
import { Swatches, type Appearance } from './design/Appearance'
import { useApp } from './context'
import { backupSchema, formatDate, formatError, gradeSchema, parseInput, questionSetSchema, submissionSchema, type Backup, type State } from './model'
import { copy, downloadJSON, stringify } from './export'
import { parseBackup, previewRestore, restoreBackup, saveBackup } from './storage'
import { analysisPrompt, gradingPrompt, markdownExample, protocols, questionPrompt, retryPrompt, summaryPrompt } from './protocol'
import { directAi } from './reviewProtocol'
import { testAiConnection, useAiConfig, type ReasoningEffort } from './ai'
import { DEFAULT_AI_MODEL, normalizeBaseUrl, sameAiEndpoint } from './aiCore'
import { Badge, Modal, Notice } from './ui'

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
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　PROTOCOL</span><h1>AI 对接与格式协议</h1><p>{!directAi?'可使用文件与剪贴板交换题目和批改结果。':'可配置模型接口，也可用文件与剪贴板交换题目和批改结果。'}</p></div><div className="actions wrap">{directAi && <button className="btn primary" onClick={() => go('settings')}><Cpu size={16} />配置直连 API</button>}<button className="btn" onClick={() => go('import')}><Upload size={16} />去导入题目</button></div></div>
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
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　PREFERENCES</span><h1>设置与备份</h1><p>{!directAi?'管理显示主题和本地学习数据。':'管理外观、AI 模型接口和本地学习数据。'}</p></div></div>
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
    {directAi && <AiSettingsSection />}
    <section className="card flow">
      <div className="section-head"><div><h2>备份与恢复</h2><p className="meta">备份包含本地题库、答卷、批改、订正、图片和深浅色模式。{directAi&&'不含 AI 配置或密钥。'}</p></div><Database size={19} className="muted" /></div>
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

export function AiSetup({ label = '配置 API 密钥' }: { label?: string }) {
  const { server, hasKey, refreshStatus } = useAiConfig()
  const [open, setOpen] = useState(false)
  if (!directAi) return null
  if (!server.checked && !hasKey) return <span className="meta" role="status">正在检查服务端配置…</span>
  return <>
    {server.failed && !hasKey && <span className="meta" role="status">无法读取服务端配置。
      <button className="text-button" type="button" onClick={() => void refreshStatus(true)}>重试检查</button>
    </span>}
    <button type="button" className="text-button ai-setup" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {hasKey ? '模型设置' : label}
    </button>
    {open && createPortal(<Modal title="配置 AI 接口" wide close={() => setOpen(false)}>
      <AiSettingsSection done={() => setOpen(false)} />
    </Modal>, document.body)}
  </>
}

function AiSettingsSection({ done }: { done?: () => void }) {
  const { toast } = useApp()
  const { config, canUseServerKey, update, clearKey, hasKey, server, refreshStatus } = useAiConfig()
  const [baseUrl, setBaseUrl] = useState(config.baseUrl)
  const [apiKey, setApiKey] = useState(config.apiKey)
  const [llmModel, setLlmModel] = useState(config.llmModel)
  const [vlmModel, setVlmModel] = useState(config.vlmModel)
  const [effort, setEffort] = useState<ReasoningEffort>(config.reasoningEffort)
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState<'' | 'llm' | 'vlm'>('')
  const [notice, setNotice] = useState<{ kind: 'info' | 'error' | 'success'; text: string }>({ kind: 'info', text: '' })

  const [dirty, setDirty] = useState(false)
  const loading = !server.checked && !config.apiKey
  let serverMatches = false
  try { serverMatches = server.serverKeyConfigured && sameAiEndpoint(normalizeBaseUrl(baseUrl, true), server.defaultBaseUrl) }
  catch { /* Incomplete address. Save will display the validation error. */ }
  const missing = !apiKey.trim() && !serverMatches

  useEffect(() => {
    if (dirty) return
    setBaseUrl(config.baseUrl)
    setApiKey(config.apiKey)
    setLlmModel(config.llmModel)
    setVlmModel(config.vlmModel)
    setEffort(config.reasoningEffort)
  }, [dirty, config.baseUrl, config.apiKey, config.llmModel, config.vlmModel, config.reasoningEffort])

  function changeAddress(next: string) {
    setBaseUrl(next)
    if (!apiKey.trim()) return
    try {
      if (sameAiEndpoint(normalizeBaseUrl(baseUrl, true), normalizeBaseUrl(next, true))) return
    } catch { /* Incomplete URLs are not trusted destinations. */ }
    setApiKey('')
    setShowKey(false)
    setNotice({ kind: 'info', text: '接口地址已改变，请为新地址填写密钥。保存前，原配置仍然有效。' })
  }

  function draftConfig() {
    return {
      baseUrl: normalizeBaseUrl(baseUrl, true),
      apiKey: apiKey.trim(),
      llmModel: llmModel.trim() || DEFAULT_AI_MODEL,
      vlmModel: vlmModel.trim() || DEFAULT_AI_MODEL,
      reasoningEffort: effort,
    }
  }

  function save() {
    try {
      update(draftConfig())
      setDirty(false)
      setShowKey(false)
      if (!missing) done?.()
      setNotice({ kind: 'success', text: 'AI 模型配置已保存在当前浏览器。' })
      toast('已保存 AI 模型配置。')
    } catch (error) { setNotice({ kind: 'error', text: formatError(error) }) }
  }

  function removeKey() {
    try {
      clearKey()
      setApiKey('')
      setShowKey(false)
      setNotice({ kind: 'info', text: '已清除当前浏览器保存的 API 密钥。' })
      toast('已清除本机 API 密钥。')
    } catch (error) { setNotice({ kind: 'error', text: formatError(error) }) }
  }

  async function testModality(modality: 'llm' | 'vlm') {
    if (testing || missing || loading) return
    setTesting(modality)
    setNotice({ kind: 'info', text: modality === 'vlm' ? '正在测试 VLM 视觉识图连通性…' : '正在测试 LLM 文本连通性…' })
    try {
      const res = await testAiConnection(modality, draftConfig())
      const label = modality === 'vlm' ? 'VLM 视觉识图' : 'LLM 文本'
      setNotice({ kind: 'success', text: `${label}连通成功（${res.model} · ${res.elapsedMs} ms）：${res.reply}` })
    } catch (error) {
      setNotice({ kind: 'error', text: formatError(error) })
    } finally {
      setTesting('')
    }
  }

  const keyStatus = loading ? '正在检查服务端配置…' : config.apiKey.trim()
    ? '本机密钥已配置'
    : canUseServerKey
      ? '服务端已预置密钥'
      : server.failed ? '预置状态未知' : '未配置密钥'

  return <section className="card flow ai-settings" aria-label="AI 模型对接" onChangeCapture={() => {
    setDirty(true)
    setNotice({ kind: 'info', text: '' })
  }}>
    <div className="section-head">
      <div>
        {!done && <h2>AI 模型对接</h2>}
        <p className="meta">测试会调用所填接口，可能产生费用。保存后，密钥仅存当前浏览器，不随备份导出。</p>
      </div>
      <Badge tone={hasKey ? 'teal' : ''}>{keyStatus}</Badge>
    </div>
    {server.failed && <p role="status">无法读取服务端配置，可使用本机密钥。<button className="text-button" type="button" onClick={() => void refreshStatus(true)}>重试检查</button></p>}
    {dirty && <p role="status" className="meta">修改尚未保存。测试只使用表单内容，离开后仍使用已保存的配置。</p>}
    <div className="fields two" inert={!!testing || loading}>
      <label className="field">接口地址（Base URL）
        <input aria-label="接口地址" value={baseUrl} onChange={e => changeAddress(e.target.value)} placeholder="https://api.deepseek.com" spellCheck={false} />
      </label>
      <label className="field">推理强度
        <select aria-label="推理强度" value={effort} onChange={e => setEffort(e.target.value as ReasoningEffort)}>
          <option value="low">均衡思考（默认推荐）</option>
          <option value="none">极速直出（关闭思考）</option>
          <option value="high">深度推理</option>
          <option value="max">极限推理</option>
        </select>
      </label>
      <label className="field">文本模型（LLM）
        <input aria-label="文本模型" list="deepseek-models" value={llmModel} onChange={e => setLlmModel(e.target.value)} placeholder="deepseek-flash" spellCheck={false} />
      </label>
      <label className="field">视觉识图模型（VLM）
        <input aria-label="视觉识图模型" list="deepseek-models" value={vlmModel} onChange={e => setVlmModel(e.target.value)} placeholder="deepseek-flash" spellCheck={false} />
      </label>
    </div>
    <datalist id="deepseek-models">
      <option value="deepseek-flash" />
      <option value="deepseek-v4-pro" />
    </datalist>
    <label className="field">API 密钥
      <div className="input-row" inert={!!testing || loading}>
        <input type={showKey ? 'text' : 'password'} aria-label="API 密钥" autoComplete="off" spellCheck={false}
          value={apiKey} onChange={e => setApiKey(e.target.value)}
          placeholder={serverMatches ? '服务端已配置密钥，可填写个人密钥覆盖' : '填入当前接口的 API 密钥'} />
        <button type="button" className="btn small" onClick={() => setShowKey(v => !v)}>{showKey ? '隐藏' : '显示'}</button>
      </div>
    </label>
    {missing && !loading && notice.kind !== 'error' && <p className="meta" role={dirty || server.serverKeyConfigured ? 'alert' : undefined}>
      {server.serverKeyConfigured ? '自定义 AI 接口地址需要单独填写密钥。' : '填写 API 密钥后可测试连接。'}
    </p>}
    <div className="actions wrap">
      <button type="button" className="btn primary" disabled={!!testing || loading || (!!done && missing)} onClick={save}><Cpu size={16} />保存 AI 配置</button>
      <button type="button" className="btn" disabled={!!testing || missing || loading} onClick={() => void testModality('llm')}><Sparkles size={16} />{testing === 'llm' ? '测试 LLM 中…' : '测试 LLM'}</button>
      <button type="button" className="btn" disabled={!!testing || missing || loading} onClick={() => void testModality('vlm')}><Eye size={16} />{testing === 'vlm' ? '测试 VLM 中…' : '测试 VLM 识图'}</button>
      {config.apiKey.trim() ? <button type="button" className="btn" disabled={!!testing} onClick={removeKey}>清除本机密钥</button>
        : !!apiKey.trim() && <button type="button" className="btn" disabled={!!testing} onClick={() => {setApiKey(''); setShowKey(false); setNotice({kind:'info',text:''})}}>清空输入</button>}
    </div>
    <Notice kind={notice.kind} message={notice.text} />
  </section>
}
