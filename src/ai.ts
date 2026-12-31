import { useCallback, useEffect, useSyncExternalStore } from 'react'
import {
  DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL, buildDeepSeekPayload, defaultAiConfig,
  extractJsonFromAi, normalizeAiGrade, normalizeAiQuestionSet, normalizeBaseUrl,
  reasoningEffortSchema, redactSecrets, sameAiEndpoint,
  type AiConfig, type AiContentPart, type AiMessage, type QuestionSetScopeHint, type ReasoningEffort,
} from './aiCore'
import { account, getImages } from './storage'
import { submission } from './export'
import { inkPng } from './ink'
import { analysisPrompt, gradingPrompt, questionPrompt, retryPrompt, summaryPrompt } from './protocol'
import { directAi, onSite } from './reviewProtocol'
import {
  names, optionsFor, partScoreable, type Attempt, type Grade, type ImageRef,
  type Ink, type Question, type QuestionSet, type State,
} from './model'
import type { Row, summarize } from './analytics'

export type { AiConfig, AiContentPart, AiMessage, ReasoningEffort }
export { DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL }

export type AiServerStatus = {
  checked: boolean
  failed?: boolean
  serverKeyConfigured: boolean
  defaultBaseUrl: string
  defaultLlmModel: string
  defaultVlmModel: string
}

const configKey = () => `studyloop-ai-config:v1:${account || 'local'}`
const listeners = new Set<() => void>()
const emit = () => { for (const fn of listeners) fn() }
const subscribeStore = (fn: () => void) => {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

let cachedKey = ''
let cachedRaw = ''
let cachedConfig: AiConfig = defaultAiConfig()

export function loadAiConfig(): AiConfig {
  const key = configKey()
  let raw = ''
  try { raw = localStorage.getItem(key) ?? '' } catch { raw = '' }
  if (key === cachedKey && raw === cachedRaw) return cachedConfig
  cachedKey = key
  cachedRaw = raw
  if (!raw) {
    cachedConfig = defaultAiConfig()
    if (serverStatus.serverKeyConfigured && serverCacheAccount === account) {
      cachedConfig.baseUrl = serverStatus.defaultBaseUrl
      cachedConfig.llmModel = serverStatus.defaultLlmModel
      cachedConfig.vlmModel = serverStatus.defaultVlmModel
    }
    return cachedConfig
  }
  try {
    const parsed = JSON.parse(raw) as Partial<AiConfig>
    const effort = reasoningEffortSchema.safeParse(parsed.reasoningEffort)
    cachedConfig = {
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : DEFAULT_AI_BASE_URL,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      llmModel: typeof parsed.llmModel === 'string' && parsed.llmModel.trim() ? parsed.llmModel.trim() : DEFAULT_AI_MODEL,
      vlmModel: typeof parsed.vlmModel === 'string' && parsed.vlmModel.trim() ? parsed.vlmModel.trim() : DEFAULT_AI_MODEL,
      reasoningEffort: effort.success ? effort.data : 'low',
    }
  } catch {
    cachedConfig = defaultAiConfig()
  }
  return cachedConfig
}

export function saveAiConfig(patch: Partial<AiConfig>): AiConfig {
  const current = loadAiConfig()
  const effort = reasoningEffortSchema.safeParse(patch.reasoningEffort ?? current.reasoningEffort)
  const next: AiConfig = {
    baseUrl: (patch.baseUrl ?? current.baseUrl).trim() || DEFAULT_AI_BASE_URL,
    apiKey: (patch.apiKey ?? current.apiKey).trim(),
    llmModel: (patch.llmModel ?? current.llmModel).trim() || DEFAULT_AI_MODEL,
    vlmModel: (patch.vlmModel ?? current.vlmModel).trim() || DEFAULT_AI_MODEL,
    reasoningEffort: effort.success ? effort.data : 'low',
  }
  const key = configKey()
  const serialized = JSON.stringify(next)
  try { localStorage.setItem(key, serialized) } catch {
    throw new Error('无法写入浏览器存储，AI 配置和密钥未更改。请检查站点存储权限及剩余空间。')
  }
  cachedKey = key
  cachedRaw = serialized
  cachedConfig = next
  emit()
  return next
}

export function clearAiKey(): AiConfig {
  return saveAiConfig({ apiKey: '' })
}

let serverCacheAccount = ''
let serverStatus: AiServerStatus = {
  checked: !onSite,
  serverKeyConfigured: false,
  defaultBaseUrl: DEFAULT_AI_BASE_URL,
  defaultLlmModel: DEFAULT_AI_MODEL,
  defaultVlmModel: DEFAULT_AI_MODEL,
}
let pendingStatus: Promise<AiServerStatus> | null = null

export async function refreshAiServerStatus(force = false): Promise<AiServerStatus> {
  if (!onSite || !account) {
    serverStatus = { ...serverStatus, checked: true }
    return serverStatus
  }
  if (!force && serverStatus.checked && serverCacheAccount === account) return serverStatus
  if (pendingStatus) return pendingStatus
  if (force) {
    serverStatus = { ...serverStatus, failed: false, checked: false, serverKeyConfigured: false }
    emit()
  }
  pendingStatus = (async () => {
    try {
      const r = await fetch('/api/studyloop/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-StudyLoop-Account': account },
        body: JSON.stringify({ action: 'status' }),
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(12_000),
      })
      if (!r.ok) throw new Error()
      const data = await r.json() as Partial<AiServerStatus>
      if (typeof data.serverKeyConfigured !== 'boolean') throw new Error()
      serverCacheAccount = account
      serverStatus = {
        checked: true,
        serverKeyConfigured: Boolean(data.serverKeyConfigured),
        defaultBaseUrl: data.defaultBaseUrl || DEFAULT_AI_BASE_URL,
        defaultLlmModel: data.defaultLlmModel || DEFAULT_AI_MODEL,
        defaultVlmModel: data.defaultVlmModel || DEFAULT_AI_MODEL,
      }
      // The unconfigured browser now knows the effective hosted defaults.
      if (!cachedRaw) cachedKey = ''
      emit()
    } catch {
      serverCacheAccount = account
      serverStatus = { ...serverStatus, checked: true, failed: true, serverKeyConfigured: false }
      emit()
    } finally {
      pendingStatus = null
    }
    return serverStatus
  })()
  return pendingStatus
}

export function useAiConfig() {
  const config = useSyncExternalStore(subscribeStore, loadAiConfig, defaultAiConfig)
  const server = useSyncExternalStore(subscribeStore, () => serverStatus, () => serverStatus)
  useEffect(() => {
    if (onSite && account && (!server.checked || serverCacheAccount !== account)) {
      void refreshAiServerStatus()
    }
  }, [server.checked])
  const update = useCallback((patch: Partial<AiConfig>) => saveAiConfig(patch), [])
  const clearKey = useCallback(() => clearAiKey(), [])
  let canUseServerKey = false
  if (server.serverKeyConfigured) {
    try {
      canUseServerKey = sameAiEndpoint(normalizeBaseUrl(config.baseUrl, true), server.defaultBaseUrl)
    } catch { /* An invalid saved address must remain editable. */ }
  }
  const hasKey = directAi && Boolean(config.apiKey.trim() || canUseServerKey)
  return { config, server, canUseServerKey, hasKey, update, clearKey, refreshStatus: refreshAiServerStatus }
}

// Rotate upright and transcode AVIF or oversized images into VLM-compatible JPEG/PNG.
// Original IndexedDB images are never altered.
export async function prepareVlmImage(
  dataUrl: string,
  options: { rotation?: 0 | 90 | 180 | 270; maxEdge?: number; maxChars?: number } = {},
): Promise<string> {
  const rotation = options.rotation ?? 0
  const maxEdge = options.maxEdge ?? 2200
  const maxChars = options.maxChars ?? 3_200_000
  const directSupported = /^data:image\/(?:png|jpeg|webp|gif);base64,/.test(dataUrl)
  const image = new Image()
  image.src = dataUrl
  await image.decode()
  const naturalW = Math.max(1, image.naturalWidth)
  const naturalH = Math.max(1, image.naturalHeight)
  if (rotation === 0 && directSupported && Math.max(naturalW, naturalH) <= maxEdge && dataUrl.length <= maxChars) {
    return dataUrl
  }
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器无法生成视觉识图副本。')
  const swapped = rotation === 90 || rotation === 270
  for (const edge of [maxEdge, ...[1800, 1440, 1120, 860].filter(n => n < maxEdge)]) {
    const scale = Math.min(1, edge / Math.max(naturalW, naturalH))
    const drawW = Math.max(1, Math.round(naturalW * scale))
    const drawH = Math.max(1, Math.round(naturalH * scale))
    canvas.width = swapped ? drawH : drawW
    canvas.height = swapped ? drawW : drawH
    ctx.save()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    if (rotation === 90) {
      ctx.translate(canvas.width, 0)
      ctx.rotate(Math.PI / 2)
    } else if (rotation === 180) {
      ctx.translate(canvas.width, canvas.height)
      ctx.rotate(Math.PI)
    } else if (rotation === 270) {
      ctx.translate(0, canvas.height)
      ctx.rotate(-Math.PI / 2)
    }
    ctx.drawImage(image, 0, 0, drawW, drawH)
    ctx.restore()
    const out = canvas.toDataURL('image/jpeg', 0.88)
    if (out.length <= maxChars) {
      canvas.width = canvas.height = 0
      return out
    }
  }
  canvas.width = canvas.height = 0
  throw new Error('图片过大，无法压缩至视觉模型限制内，请裁剪后再试。')
}

export async function callAiChat(options: {
  modality: 'llm' | 'vlm'
  messages: AiMessage[]
  jsonMode?: boolean
  effort?: ReasoningEffort
  maxTokens?: number
  config?: AiConfig
  signal?: AbortSignal
}): Promise<{ content: string; reasoning?: string; model: string }> {
  if (!directAi) throw new Error('当前环境不支持直连 AI，请在完整工作区使用。')
  const cfg = options.config ?? loadAiConfig()
  if (!cfg.apiKey.trim() && (!serverStatus.serverKeyConfigured || !sameAiEndpoint(normalizeBaseUrl(cfg.baseUrl, true), serverStatus.defaultBaseUrl))) {
    throw new Error('请先为当前接口配置 API 密钥。')
  }
  const model = options.modality === 'vlm' ? cfg.vlmModel : cfg.llmModel
  const reasoningEffort = options.effort ?? cfg.reasoningEffort

  if (import.meta.env.MODE === 'hosted') {
    const r = await fetch('/api/studyloop/ai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-StudyLoop-Account': account,
      },
      body: JSON.stringify({
        action: 'chat',
        baseUrl: !options.config && !cachedRaw ? undefined : cfg.baseUrl,
        ...(cfg.apiKey.trim() ? { apiKey: cfg.apiKey.trim() } : {}),
        modality: options.modality,
        model: !options.config && !cachedRaw ? undefined : model,
        reasoningEffort,
        jsonMode: options.jsonMode,
        maxTokens: options.maxTokens,
        messages: options.messages,
      }),
      credentials: 'same-origin',
      cache: 'no-store',
      signal: options.signal ?? AbortSignal.timeout(125_000),
    })
    const data = await r.json().catch(() => null) as { content?: string; reasoning?: string; model?: string; error?: string } | null
    if (!r.ok || !data?.content) {
      throw new Error(data?.error || `AI 请求失败（HTTP ${r.status}）。`)
    }
    return { content: data.content, reasoning: data.reasoning, model: data.model || model }
  }

  // Standalone browser-direct transport
  const apiKey = cfg.apiKey.trim()
  const baseUrl = normalizeBaseUrl(cfg.baseUrl, true)
  const payload = buildDeepSeekPayload({
    model,
    messages: options.messages,
    reasoningEffort,
    jsonMode: options.jsonMode,
    maxTokens: options.maxTokens,
  })
  const r = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: options.signal ?? AbortSignal.timeout(125_000),
  })
  const data = await r.json().catch(() => null) as Record<string, unknown> | null
  if (!r.ok) {
    const errObj = (data?.error && typeof data.error === 'object' ? data.error : null) as Record<string, unknown> | null
    const rawMsg = typeof errObj?.message === 'string' ? errObj.message : `HTTP ${r.status}`
    if (r.status === 401 || r.status === 403) throw new Error('API 密钥无效或已过期，请核对后重试。')
    if (r.status === 402) throw new Error('模型服务返回余额不足，请检查账户或更换密钥。')
    if (r.status === 429) throw new Error('调用频率受限，请稍候数秒再试。')
    throw new Error(`AI 请求失败：${redactSecrets(rawMsg, apiKey).slice(0, 320)}`)
  }
  if (!data) throw new Error('上游模型未返回有效 JSON，请检查接口地址或稍后重试。')
  if (JSON.stringify(data).includes(apiKey)) throw new Error('上游模型响应包含敏感信息，已拦截。')
  const choices = Array.isArray(data?.choices) ? data.choices : []
  const first = (choices[0] && typeof choices[0] === 'object' ? choices[0] : {}) as Record<string, unknown>
  const msg = (first.message && typeof first.message === 'object' ? first.message : {}) as Record<string, unknown>
  const content = typeof msg.content === 'string' ? msg.content : ''
  if (!content.trim()) throw new Error('模型未返回有效文本内容，请重试。')
  const reasoning = typeof msg.reasoning_content === 'string' ? msg.reasoning_content : undefined
  return { content, reasoning, model: typeof data?.model === 'string' ? data.model : model }
}

function testSwatch() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器无法生成测试图片。')
  ctx.fillStyle = '#ff0000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

export async function testAiConnection(modality: 'llm' | 'vlm', override?: AiConfig) {
  const started = performance.now()
  const content: string | AiContentPart[] = modality === 'vlm'
    ? [
        { type: 'text', text: '请识别图片中的纯色色块。只返回 JSON 对象，包含 ok（是否识别成功，布尔值）、modality（固定为 "vlm"）、color（小写英文基本颜色名）和 summary（简短中文说明）。' },
        { type: 'image_url', image_url: { url: testSwatch(), detail: 'low' } },
      ]
    : '请返回 JSON：{"ok":true,"modality":"llm","summary":"简短中文确认"}'
  const reply = await callAiChat({
    modality,
    config: override,
    effort: 'none',
    jsonMode: true,
    messages: [
      { role: 'system', content: '你是 StudyLoop AI 连通性自检助手，只输出合法 JSON 对象。' },
      { role: 'user', content },
    ],
  })
  const parsed = extractJsonFromAi(reply.content) as { ok?: unknown; modality?: unknown; color?: unknown; summary?: unknown } | null
  if (parsed?.ok !== true || parsed.modality !== modality) {
    throw new Error('模型未确认本次测试成功，请检查模型名称和接口协议。')
  }
  if (modality === 'vlm' && parsed.color !== 'red') {
    throw new Error('模型未正确识别测试色块，请检查视觉模型是否支持图片输入。')
  }
  return {
    ok: true as const,
    model: reply.model,
    elapsedMs: Math.round(performance.now() - started),
    reply: typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim().slice(0, 120) : '测试通过',
  }
}

export type AiExamRequest = {
  prompt: string
  images?: { name: string; dataUrl: string }[]
  subject?: { id: string; name: string }
  chapter?: { id: string; name: string }
  section?: { id: string; name: string }
  kind?: QuestionSet['exam']['kind']
  title?: string
  minutes?: number
  questionCount?: number
  difficulty?: Question['difficulty'] | ''
  editingId?: string
}

export async function generateAiQuestionSet(req: AiExamRequest, state: State) {
  const images = req.images ?? []
  const usedVlm = images.length > 0
  const scopeHint: QuestionSetScopeHint = {
    subject: req.subject,
    chapter: req.chapter,
    section: req.section,
    kind: req.kind,
    title: req.title?.trim() || undefined,
    minutes: req.minutes,
    existingPaperIds: new Set(state.papers.map(p => p.id)),
    editingId: req.editingId,
  }
  const catalogContext = [
    req.subject ? `指定科目：${req.subject.name}（ID: ${req.subject.id}）` : '科目：请根据内容命名并生成合法英文 ID',
    req.chapter ? `指定章节：${req.chapter.name}（ID: ${req.chapter.id}）` : '章节：请根据内容命名并生成合法英文 ID',
    req.section ? `指定小节：${req.section.name}（ID: ${req.section.id}）` : '小节：请根据内容命名并生成合法英文 ID',
    req.title?.trim() ? `试卷标题：${req.title.trim()}` : '',
    `考试类型：${req.kind ?? '小节测验'}`,
    req.questionCount && !usedVlm ? `目标题量：${req.questionCount} 题` : '',
    req.difficulty ? `难度倾向：${req.difficulty}` : '',
  ].filter(Boolean).join('\n')

  const instruction = [
    questionPrompt,
    '额外严格约束：',
    '1. 只输出一个合法的 QuestionSet v1 JSON 对象（不要包裹在 Markdown 解释中）。',
    '2. 所有 id 字段只能使用英文字母、数字、横线或下划线（如 q1, part-a）。',
    '3. 数学公式统一使用 $...$ 或独立行 $$...$$ LaTeX 语法。',
    '4. 单选题/多选题必须包含 options 数组（id 为 A, B, C...）；综合题（composite）必须包含 parts 小问数组，且各小问 points 之和严格等于整题 points；其余主观题若无小问则 parts 置为空数组 []。',
    '5. 每道题均须给出清晰的参考答案 answer 与评分标准 rubric。',
    usedVlm ? '6. 当前附带了试卷或教材图片，请使用视觉能力完整、准确地识别图中所有题干、选项、图表文字描述与数学公式并结构化为 QuestionSet；若原图未附答案，请自行推导补全准确的参考答案与评分标准。' : '',
    '\n目录与参数：\n' + catalogContext,
    req.prompt.trim() ? '\n用户要求：\n' + req.prompt.trim() : '',
  ].filter(Boolean).join('\n')

  let userContent: string | AiContentPart[] = instruction
  if (usedVlm) {
    const parts: AiContentPart[] = [{ type: 'text', text: instruction }]
    for (const [i, img] of images.entries()) {
      const normalized = await prepareVlmImage(img.dataUrl, { maxChars: Math.min(3_200_000, Math.floor(11_000_000 / images.length)) })
      parts.push({ type: 'text', text: `【上传试卷图片 ${i + 1}：${img.name}】` })
      parts.push({ type: 'image_url', image_url: { url: normalized, detail: 'high' } })
    }
    userContent = parts
  }

  const reply = await callAiChat({
    modality: usedVlm ? 'vlm' : 'llm',
    jsonMode: true,
    messages: [
      { role: 'system', content: '你是严谨的学科命题与试卷数字化专家，严格遵循 StudyLoop QuestionSet v1 JSON 协议输出。' },
      { role: 'user', content: userContent },
    ],
  })

  const parsed = extractJsonFromAi(reply.content)
  const sets = normalizeAiQuestionSet(parsed, scopeHint)
  return { sets, usedVlm, imageCount: images.length, model: reply.model }
}

export async function gradeAttemptWithAi(
  attempt: Attempt,
  state: State,
  onProgress?: (step: string) => void,
): Promise<{ grade: Grade; total: number; max: number; usedVlm: boolean; imageCount: number }> {
  onProgress?.('正在整理答卷与手写图片…')
  const doc = await submission(attempt)
  const parts: AiContentPart[] = []
  let imageCount = 0

  const headerText = [
    gradingPrompt,
    '额外严格约束：',
    `1. 只输出一个合法的 GradingResult v1 JSON 对象，其中 subjectId="${doc.subjectId}"，examId="${doc.examId}"，attemptId="${doc.attemptId}"。`,
    '2. results 数组必须完整覆盖试卷中的每一道题，questionId 与小问 parts[].id 必须原样匹配。',
    '3. 未作答的题目或小问得分必须为 0；含小问的题目整题 score 必须严格等于各小问 score 之和；所有分值最多保留两位小数且不超过对应满分。',
    '4. 若附带了【题图】或【学生手写/拍照作答图】，请仔细阅读图片中的手写公式、推导步骤、箭头与涂改痕迹后再评分，并在 explanation 与 deductions 中指出具体步骤得失。',
    '5. errorTypes 请从常用错误类型（概念理解、公式使用、计算错误、审题失误、证明不严谨、程序逻辑、未作答、其他）中选择贴切项，weakTags 填写薄弱知识点名称，advice 给出简明可执行的整卷学习建议。',
    `\n试卷标题：${doc.set.exam.title}（满分 ${doc.maxScore} 分）`,
  ].join('\n')
  parts.push({ type: 'text', text: headerText })

  for (const [idx, q] of doc.set.exam.questions.entries()) {
    const a = doc.answers[idx]
    const choiceList = optionsFor(q)
    const blockLines = [
      `\n---`,
      `### 第 ${idx + 1} 题（questionId: "${q.id}"，题型: ${names[q.type]}，满分: ${q.points} 分）`,
      `知识点标签：${q.tags.join('、') || '无'}`,
      `题干：\n${q.prompt}`,
      q.graph ? `图形结构 JSON：\n${JSON.stringify(q.graph)}` : '',
      choiceList.length ? `选项：\n${choiceList.map(o => `${o.id}. ${o.text}`).join('\n')}` : '',
      q.answer ? `参考答案：${q.answer}` : '',
      q.rubric ? `评分标准：${q.rubric}` : '',
      `学生作答状态：${a.unanswered ? '未作答（本题必须给 0 分）' : '已作答'}`,
      a.selected.length ? `学生所选选项：${a.selected.join(', ')}` : '',
      a.text.trim() ? `学生整题文字作答：\n${a.text}` : '',
    ].filter(Boolean)
    parts.push({ type: 'text', text: blockLines.join('\n') })

    for (const [mIdx, media] of q.media.entries()) {
      imageCount++
      onProgress?.(`正在处理第 ${idx + 1} 题题图 (${imageCount})…`)
      const url = await prepareVlmImage(media.dataUrl, { maxEdge: 2000 })
      parts.push({ type: 'text', text: `【第 ${idx + 1} 题 (${q.id}) 题图 ${mIdx + 1}：${media.alt}】` })
      parts.push({ type: 'image_url', image_url: { url, detail: 'high' } })
    }

    for (const [imgIdx, img] of a.images.entries()) {
      imageCount++
      onProgress?.(`正在转换手写/拍照答卷图片 (${imageCount})…`)
      const url = await prepareVlmImage(img.dataUrl, { rotation: img.rotation, maxEdge: 2200 })
      parts.push({ type: 'text', text: `【第 ${idx + 1} 题 (${q.id}) 学生手写作答图 ${imgIdx + 1}：${img.name}】` })
      parts.push({ type: 'image_url', image_url: { url, detail: 'high' } })
    }

    for (const [pIdx, part] of q.parts.entries()) {
      const ansPart = a.parts[pIdx]
      const scoreable = partScoreable(attempt.answers[q.id], part.id)
      parts.push({
        type: 'text',
        text: [
          `#### 小问 "${part.id}"（满分 ${part.points} 分，可得分状态：${scoreable ? '已作答' : '未作答，必须给 0 分'}）`,
          `小问题干：${part.prompt}`,
          part.answer ? `小问参考答案：${part.answer}` : '',
          part.rubric ? `小问评分标准：${part.rubric}` : '',
          ansPart?.text.trim() ? `学生本小问文字作答：\n${ansPart.text}` : (ansPart?.images.length ? '学生本小问作答见下方手写图片。' : a.images.length ? '请结合整题手写图片检查本小问作答。' : '未作答。'),
        ].filter(Boolean).join('\n'),
      })
      for (const [imgIdx, img] of (ansPart?.images ?? []).entries()) {
        imageCount++
        onProgress?.(`正在转换小问 ${part.id} 手写图片 (${imageCount})…`)
        const url = await prepareVlmImage(img.dataUrl, { rotation: img.rotation, maxEdge: 2200 })
        parts.push({ type: 'text', text: `【第 ${idx + 1} 题 (${q.id}) 小问 (${part.id}) 学生手写作答图 ${imgIdx + 1}：${img.name}】` })
        parts.push({ type: 'image_url', image_url: { url, detail: 'high' } })
      }
    }
  }

  const usedVlm = imageCount > 0
  const config = loadAiConfig()
  onProgress?.(usedVlm ? `${config.vlmModel} 正在识图批改（含 ${imageCount} 张图像）…` : `${config.llmModel} 正在智能批改答卷…`)
  const reply = await callAiChat({
    modality: usedVlm ? 'vlm' : 'llm',
    jsonMode: true,
    messages: [
      { role: 'system', content: '你是公正、细致的学科阅卷老师，精通手写数学公式与步骤识别，严格按 StudyLoop GradingResult v1 JSON 格式返回批改结果。' },
      { role: 'user', content: usedVlm ? parts : parts.map(p => p.type === 'text' ? p.text : '').join('\n') },
    ],
  })

  const parsed = extractJsonFromAi(reply.content)
  const checked = normalizeAiGrade(attempt, state, parsed, `AI (${reply.model})`)
  return {
    grade: checked.grade,
    total: checked.total,
    max: checked.max,
    usedVlm,
    imageCount,
  }
}

export async function reviewCorrectionWithAi(input: {
  attempt: Attempt
  question: Question
  grade: Grade
  text: string
  reflection: string
  ink?: Ink
  images: ImageRef[]
  draft: Map<string, string>
}): Promise<{ markdown: string; usedVlm: boolean; model: string }> {
  const { attempt, question: q, grade, text, reflection, ink, images, draft } = input
  const result = grade.results.find(r => r.questionId === q.id)
  const parts: AiContentPart[] = []
  let imageCount = 0

  parts.push({
    type: 'text',
    text: [
      '请检查并点评学生对下面这道错题的订正过程，判断其是否真正纠正了原有错误：',
      `科目与章节：${attempt.snapshot.subject.name} / ${attempt.snapshot.chapter.name}`,
      `原题（满分 ${q.points} 分，原得分 ${result?.score ?? 0} 分）：\n${q.prompt}`,
      q.graph ? `图形结构 JSON：\n${JSON.stringify(q.graph)}` : '',
      optionsFor(q).length ? `选项：\n${optionsFor(q).map(o => `${o.id}. ${o.text}`).join('\n')}` : '',
      q.parts.length ? `小问：\n${q.parts.map(p => `(${p.id}) [${p.points}分] ${p.prompt} 参考答案：${p.answer || '—'}`).join('\n')}` : '',
      (result?.correctAnswer || q.answer) ? `参考答案：${result?.correctAnswer || q.answer}` : '',
      result?.deductions ? `原扣分原因：${result.deductions}` : '',
      text.trim() ? `学生订正文字：\n${text.trim()}` : '',
      reflection.trim() ? `学生错误总结与心得：\n${reflection.trim()}` : '',
      '\n请用清晰的中文 Markdown（公式用 $LaTeX$）输出：1. **订正结论**（已完全掌握 / 基本正确但有细节疏漏 / 仍存在关键误区）；2. **步骤点评**；3. **建议状态与巩固提示**。',
    ].filter(Boolean).join('\n\n'),
  })

  if (ink && ink.strokes.length > 0) {
    imageCount++
    const png = await prepareVlmImage(inkPng(ink), { maxEdge: 2200 })
    parts.push({ type: 'text', text: '【学生手写订正画布】' })
    parts.push({ type: 'image_url', image_url: { url: png, detail: 'high' } })
  }

  const neededIds = images.filter(ref => !draft.has(ref.id)).map(ref => ref.id)
  const storedMap = neededIds.length ? await getImages(neededIds) : new Map<string, string>()
  for (const [i, ref] of images.entries()) {
    const rawUrl = draft.get(ref.id) ?? storedMap.get(ref.id)
    if (!rawUrl) throw new Error(`订正图片 ${ref.name} 无法读出，请重新添加。`)
    imageCount++
    const url = await prepareVlmImage(rawUrl, { rotation: ref.rotation, maxEdge: 2200 })
    parts.push({ type: 'text', text: `【学生上传订正图片 ${i + 1}：${ref.name}】` })
    parts.push({ type: 'image_url', image_url: { url, detail: 'high' } })
  }

  if (!text.trim() && !reflection.trim() && imageCount === 0) {
    throw new Error('请先在右侧手写画布书写、输入订正过程或添加订正图片，再请求 AI 点评。')
  }

  for (const [i, media] of q.media.entries()) {
    const url = await prepareVlmImage(media.dataUrl, { maxEdge: 2000 })
    parts.push({ type: 'text', text: `【原题题图 ${i + 1}：${media.alt}】` })
    parts.push({ type: 'image_url', image_url: { url, detail: 'high' } })
    imageCount++
  }

  const usedVlm = imageCount > 0
  const reply = await callAiChat({
    modality: usedVlm ? 'vlm' : 'llm',
    messages: [
      { role: 'system', content: '你是耐心的学科辅导老师，擅长审阅学生的手写订正与错因总结。' },
      { role: 'user', content: usedVlm ? parts : parts.map(p => p.type === 'text' ? p.text : '').join('\n') },
    ],
  })
  return { markdown: reply.content.trim(), usedVlm, model: reply.model }
}

export async function recognizeScanPageWithAi(pngDataUrl: string, languageLabel: string): Promise<string> {
  const normalized = await prepareVlmImage(pngDataUrl)
  const reply = await callAiChat({
    modality: 'vlm',
    effort: 'none',
    messages: [
      {
        role: 'system',
        content: '你是高精度学术文档视觉识别（VLM OCR）引擎。只输出页面上真实存在的正文、标题、列表、表格与数学公式（行内公式用 $...$，独立公式用 $$...$$），严禁编造或添加开场白、解释语。',
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: `请逐行准确识别此文档页面（主要语言：${languageLabel}），保留段落层次与数学符号，直接输出识别正文：` },
          { type: 'image_url', image_url: { url: normalized, detail: 'high' } },
        ],
      },
    ],
  })
  const text = reply.content.trim()
  if (!text) throw new Error('未识别到有效文字，请检查页面清晰度或改为手工录入。')
  return text.slice(0, 40_000)
}

export async function adaptMaterialQuestionWithAi(input: {
  title: string
  subject: string
  chapter: string
  location: string
  excerpt: string
  prompt?: string
  pageImage?: string
}): Promise<string> {
  const instruction = [
    `资料出处：《${input.title}》· ${input.location}（${[input.subject, input.chapter].filter(Boolean).join(' / ')}）`,
    input.excerpt.trim() ? `原文摘录：\n${input.excerpt.trim()}` : '',
    `改编要求：${input.prompt?.trim() || '请基于上述资料核心考点改编一道条件自包含、表述严谨的练习题题干（保留必要的已知条件与 $LaTeX$ 公式，不要直接剧透答案）。'}`,
    '请直接输出改编后的完整题干正文（Markdown + $LaTeX$），不要输出多余寒暄或代码块包裹。',
  ].filter(Boolean).join('\n\n')

  const usedVlm = Boolean(input.pageImage)
  const content: string | AiContentPart[] = usedVlm
    ? [
        { type: 'text', text: instruction },
        { type: 'image_url', image_url: { url: await prepareVlmImage(input.pageImage!, { maxEdge: 2200 }), detail: 'high' } },
      ]
    : instruction

  const reply = await callAiChat({
    modality: usedVlm ? 'vlm' : 'llm',
    messages: [
      { role: 'system', content: '你是高校与中学学科命题老师，擅长基于教材讲义原文改编高质量自包含练习题。' },
      { role: 'user', content },
    ],
  })
  return reply.content.trim().slice(0, 5000)
}

export const diagnosisLimit = 15, retryLimit = 10

export async function diagnoseWrongQuestionsWithAi(rows: Row[]): Promise<string> {
  if (!rows.length) throw new Error('当前筛选范围内没有错题可供诊断。')
  const sample = rows.slice(0, diagnosisLimit).map((r, i) => {
    const { subject, chapter, section, exam } = r.attempt.snapshot
    return [
      `${i + 1}. [${subject.name} / ${chapter.name} / ${section.name}] 《${exam.title}》`,
      `题型：${names[r.q.type]} · 难度：${r.q.difficulty} · 得分：${r.result?.score ?? 0}/${r.q.points} · 订正状态：${r.status} · 累计失分 ${r.times} 次`,
      `题干：${r.q.prompt.slice(0, 360)}`,
      `标签/错因：${[...new Set([...r.q.tags, ...(r.result?.weakTags ?? []), ...(r.result?.errorTypes ?? [])])].join('、') || '未标注'}`,
      r.result?.deductions ? `扣分原因：${r.result.deductions.slice(0, 240)}` : '',
    ].filter(Boolean).join('\n')
  }).join('\n\n')

  const reply = await callAiChat({
    modality: 'llm',
    messages: [
      { role: 'system', content: '你是精准的学情诊断导师，善于从错题样本中提炼知识盲区、思维惯性与可执行复习动作。' },
      {
        role: 'user',
        content: `${analysisPrompt}\n\n以下是当前筛选的 ${Math.min(rows.length, diagnosisLimit)} 道代表性错题（共 ${rows.length} 道）：\n\n${sample}\n\n请用简明结构化 Markdown（含 $LaTeX$ 公式）输出：1. 核心失分根因；2. 优先突破的薄弱知识点排序；3. 三步可执行强化计划。`,
      },
    ],
  })
  return reply.content.trim()
}

export async function generateRetryExamWithAi(rows: Row[], state: State): Promise<QuestionSet> {
  if (!rows.length) throw new Error('当前筛选范围内没有错题，无法生成专项强化卷。')
  const first = rows[0].attempt.snapshot
  const sample = rows.slice(0, retryLimit).map((r, i) => [
    `错题 ${i + 1}（${names[r.q.type]}，得分 ${r.result?.score ?? 0}/${r.q.points}，失分 ${r.times} 次）：${r.q.prompt.slice(0, 400)}`,
    `薄弱点与扣分：${[...r.q.tags, ...(r.result?.weakTags ?? []), ...(r.result?.errorTypes ?? [])].join('、')} | ${r.result?.deductions || ''}`,
  ].join('\n')).join('\n\n')

  const targetCount = Math.min(6, Math.max(3, Math.min(rows.length, 5)))
  const reply = await callAiChat({
    modality: 'llm',
    jsonMode: true,
    messages: [
      { role: 'system', content: '你是严谨的学科命题专家，严格遵循 StudyLoop QuestionSet v1 JSON 格式输出专项强化试卷。' },
      {
        role: 'user',
        content: [
          retryPrompt,
          questionPrompt,
          `请针对以下错题暴露的薄弱点，新编 ${targetCount} 道递进式变式强化题（严禁照抄原题数值，每题必须条件完整，含详细参考答案 answer 与评分标准 rubric）。`,
          `目录请复用：subject=${JSON.stringify(first.subject)}，chapter=${JSON.stringify(first.chapter)}，section=${JSON.stringify(first.section)}，exam.kind="专项强化"。`,
          '只输出一个合法 QuestionSet v1 JSON 对象。',
          '\n错题记录：\n' + sample,
        ].join('\n\n'),
      },
    ],
  })
  const parsed = extractJsonFromAi(reply.content)
  const [set] = normalizeAiQuestionSet(parsed, {
    subject: first.subject,
    chapter: first.chapter,
    section: first.section,
    kind: '专项强化',
    existingPaperIds: new Set(state.papers.map(p => p.id)),
  })
  return set
}

export async function summarizeLearningWithAi(
  data: ReturnType<typeof summarize>,
  scopeDescription: string,
): Promise<string> {
  const payload = {
    scope: scopeDescription,
    attempted: data.attempted,
    graded: data.graded,
    correct: data.correct,
    accuracyPercent: data.graded ? Math.round((data.correct / data.graded) * 100) : null,
    wrong: data.wrong,
    repaired: data.repaired,
    studyMinutes: Math.round(data.timeMs / 60000),
    errorTypes: data.errorTypes.slice(0, 10),
    weakTopics: data.topics.slice(0, 15),
    subjects: data.subjects,
    recentTrend: data.trend.slice(-10).map(t => ({ title: t.title, score: t.score, max: t.max, mode: t.mode, date: t.date })),
  }
  const reply = await callAiChat({
    modality: 'llm',
    messages: [
      { role: 'system', content: '你是数据驱动的学习教练，基于真实统计给出客观、克制、可落地的阶段学习报告。' },
      {
        role: 'user',
        content: `${summaryPrompt}\n\n统计数据 JSON：\n${JSON.stringify(payload, null, 2)}\n\n请用简明中文 Markdown 输出阶段总结、薄弱环节预警与下周复习优先级建议。`,
      },
    ],
  })
  return reply.content.trim()
}
