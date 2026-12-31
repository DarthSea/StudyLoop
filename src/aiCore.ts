import { z } from 'zod'
import {
  blankAnswer, checkGrade, difficulties, examTypes, id, isAnswered, names, partScoreable,
  parseInput, questionSetSchema, round, sum, version,
  type Attempt, type Question, type QuestionSet, type State,
} from './model'

export const DEFAULT_AI_BASE_URL = 'https://api.deepseek.com'
export const DEFAULT_AI_MODEL = 'deepseek-flash'

export const reasoningEffortSchema = z.enum(['none', 'low', 'high', 'max'])
export type ReasoningEffort = z.output<typeof reasoningEffortSchema>

export type AiTextPart = { type: 'text'; text: string }
export type AiImagePart = {
  type: 'image_url'
  image_url: { url: string; detail?: 'auto' | 'low' | 'high' }
}
export type AiContentPart = AiTextPart | AiImagePart
export type AiMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string | AiContentPart[]
}

export type AiConfig = {
  baseUrl: string
  apiKey: string
  llmModel: string
  vlmModel: string
  reasoningEffort: ReasoningEffort
}

export const defaultAiConfig = (): AiConfig => ({
  baseUrl: DEFAULT_AI_BASE_URL,
  apiKey: '',
  llmModel: DEFAULT_AI_MODEL,
  vlmModel: DEFAULT_AI_MODEL,
  reasoningEffort: 'low',
})

function isPrivateOrLoopbackHost(host: string): boolean {
  // URL has already canonicalized literal addresses. Only accept global unicast
  // IPv6, excluding transition ranges which can embed a second destination.
  if (host.includes(':')) return !/^[23][0-9a-f]{3}:/.test(host) || /^(?:2001:(?:0|db8|:)|2002:)/.test(host)
  if (!host.includes('.') || /\.(?:localhost|local|internal|lan|home\.arpa)$/.test(host)) return true
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!ipv4) return false
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
  if (a === 10 || a === 127 || a === 0 || a >= 224) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 169 && b === 254) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

export function normalizeBaseUrl(raw?: string, allowLocal = false): string {
  const trimmed = (raw ?? '').trim() || DEFAULT_AI_BASE_URL
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('AI 接口地址格式无效，请填写完整的 https:// 地址。')
  }
  if (parsed.username || parsed.password || parsed.href.includes('?') || parsed.href.includes('#')) {
    throw new Error('AI 接口地址不能包含账号密码、查询参数或锚点。')
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$|\.+$/g, '')
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1'
  if (parsed.protocol === 'http:') {
    if (!(allowLocal && isLoopback)) {
      throw new Error('出于安全限制，AI 接口地址必须使用 HTTPS。')
    }
  } else if (parsed.protocol !== 'https:') {
    throw new Error('AI 接口地址仅支持 HTTPS 协议。')
  }
  if (!(allowLocal && isLoopback) && isPrivateOrLoopbackHost(host)) {
    throw new Error('AI 接口地址不允许指向本机或内网地址。')
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '')
  return parsed.origin + cleanPath
}

export function redactSecrets(text: string, key: string): string {
  return text.replaceAll(key, '***').replace(/\bsk-[A-Za-z0-9_-]+/gi, 'sk-***')
}

export function sameAiEndpoint(a: string, b: string): boolean {
  const official = (base: string) => base === DEFAULT_AI_BASE_URL || base === DEFAULT_AI_BASE_URL + '/v1'
  return a === b || (official(a) && official(b))
}

export function buildDeepSeekPayload(input: {
  model?: string
  messages: AiMessage[]
  reasoningEffort?: ReasoningEffort
  jsonMode?: boolean
  maxTokens?: number
}) {
  const model = (input.model ?? '').trim() || DEFAULT_AI_MODEL
  const effort: ReasoningEffort = input.reasoningEffort ?? 'low'
  const messages = input.messages.map(msg => {
    if (msg.role === 'assistant' && Array.isArray(msg.content)) {
      // DeepSeek VLM forbids image_url in assistant turns (causes HTTP 400).
      const textOnly = msg.content
        .filter((p): p is AiTextPart => p.type === 'text')
        .map(p => p.text)
        .join('\n')
      return { role: 'assistant' as const, content: textOnly }
    }
    return msg
  })
  const payload: Record<string, unknown> = {
    model,
    messages,
    stream: false,
  }
  if (effort === 'none') {
    payload.thinking = { type: 'disabled' }
    payload.temperature = input.jsonMode ? 0.2 : 0.4
  } else {
    payload.reasoning_effort = effort
  }
  if (input.jsonMode) {
    payload.response_format = { type: 'json_object' }
  }
  if (input.maxTokens && Number.isInteger(input.maxTokens) && input.maxTokens > 0) {
    payload.max_tokens = input.maxTokens
  }
  return payload
}

export function extractJsonFromAi(raw: string): unknown {
  const cleaned = raw.replace(/^\uFEFF/, '').trim()
  if (!cleaned) throw new Error('模型未返回有效内容，请重试。')
  try {
    return parseInput(cleaned)
  } catch {
    // Extract fenced ```json block anywhere in prose, or balanced {...} / [...]
    const fenced = cleaned.match(/```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```/i)
    if (fenced) return JSON.parse(fenced[1].trim())
    const firstBrace = cleaned.indexOf('{')
    const firstBracket = cleaned.indexOf('[')
    const start = firstBrace >= 0 && firstBracket >= 0
      ? Math.min(firstBrace, firstBracket)
      : Math.max(firstBrace, firstBracket)
    if (start >= 0) {
      const opener = cleaned[start]
      const closer = opener === '{' ? '}' : ']'
      let depth = 0
      let inString = false
      let escaped = false
      for (let i = start; i < cleaned.length; i++) {
        const ch = cleaned[i]
        if (inString) {
          if (escaped) escaped = false
          else if (ch === '\\') escaped = true
          else if (ch === '"') inString = false
          continue
        }
        if (ch === '"') inString = true
        else if (ch === opener) depth++
        else if (ch === closer && --depth === 0) {
          return JSON.parse(cleaned.slice(start, i + 1))
        }
      }
    }
    throw new Error('模型返回的内容不是有效 JSON，请重试或调整提示语。')
  }
}

const VALID_KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/
export function sanitizeKey(candidate: unknown, prefix: string, used?: Set<string>): string {
  const raw = typeof candidate === 'string' ? candidate.trim() : ''
  const ascii = raw
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .replace(/^[-_]+/, '')
    .slice(0, 80)
  let base = ascii && VALID_KEY.test(ascii) && !['constructor', 'prototype'].includes(ascii)
    ? ascii
    : `${prefix}-${id().slice(0, 8)}`
  if (used) {
    let next = base
    let counter = 2
    while (used.has(next)) {
      next = `${base.slice(0, 84)}-${counter++}`
    }
    used.add(next)
    base = next
  }
  return base
}

export type QuestionSetScopeHint = {
  subject?: { id: string; name: string }
  chapter?: { id: string; name: string }
  section?: { id: string; name: string }
  kind?: QuestionSet['exam']['kind']
  title?: string
  minutes?: number
  existingPaperIds?: Set<string>
  editingId?: string
}

const validTypes = new Set(Object.keys(names))
const validDifficulties = new Set<string>(difficulties)
const validExamKinds = new Set<string>(examTypes)

function normalizeSingleSet(item: Record<string, unknown>, scope: QuestionSetScopeHint | undefined, usedExams: Set<string>): QuestionSet {
  const rawSubject = (item.subject && typeof item.subject === 'object' ? item.subject : {}) as Record<string, unknown>
  const rawChapter = (item.chapter && typeof item.chapter === 'object' ? item.chapter : {}) as Record<string, unknown>
  const rawSection = (item.section && typeof item.section === 'object' ? item.section : {}) as Record<string, unknown>
  const rawExam = (item.exam && typeof item.exam === 'object' ? item.exam : item) as Record<string, unknown>

  const subject = scope?.subject ?? {
    id: sanitizeKey(rawSubject.id, 'subj'),
    name: String(rawSubject.name ?? '综合科目').trim().slice(0, 160) || '综合科目',
  }
  const chapter = scope?.chapter ?? {
    id: sanitizeKey(rawChapter.id, 'chap'),
    name: String(rawChapter.name ?? '默认章节').trim().slice(0, 160) || '默认章节',
  }
  const section = scope?.section ?? {
    id: sanitizeKey(rawSection.id, 'sect'),
    name: String(rawSection.name ?? '默认小节').trim().slice(0, 160) || '默认小节',
  }

  const examId = scope?.editingId ?? sanitizeKey(rawExam.id, 'exam', usedExams)
  const rawKind = String(scope?.kind ?? rawExam.kind ?? '小节测验').trim()
  const kind = (validExamKinds.has(rawKind) ? rawKind : '小节测验') as QuestionSet['exam']['kind']
  const title = String(scope?.title || rawExam.title || `${section.name} · AI 练习`).trim().slice(0, 160)
  const rawMinutes = scope?.minutes ?? (rawExam.minutes != null ? Number(rawExam.minutes) : undefined)
  const minutes = rawMinutes && Number.isFinite(rawMinutes) && rawMinutes >= 1 && rawMinutes <= 1440
    ? Math.round(rawMinutes)
    : undefined

  const rawQuestions = Array.isArray(rawExam.questions) ? rawExam.questions : []
  const usedQuestions = new Set<string>()
  const questions = rawQuestions.map((qItem, idx) => {
    const q = (qItem && typeof qItem === 'object' ? qItem : {}) as Record<string, unknown>
    const rawType = String(q.type ?? 'short').trim()
    let qType = (validTypes.has(rawType) ? rawType : 'short') as Question['type']
    const qId = sanitizeKey(q.id, `q${idx + 1}`, usedQuestions)
    const isChoice = qType === 'single' || qType === 'multiple'
    const isObj = isChoice || qType === 'trueFalse'

    let options: { id: string; text: string }[] = []
    if (isChoice && Array.isArray(q.options)) {
      options = q.options
        .map((opt, j) => {
          const o = (opt && typeof opt === 'object' ? opt : { text: String(opt ?? '') }) as Record<string, unknown>
          const letter = String.fromCharCode(65 + j)
          return { id: letter, text: String(o.text ?? o.label ?? '').trim() || `选项 ${letter}` }
        })
        .slice(0, 26)
      if (options.length < 2) {
        options = [{ id: 'A', text: options[0]?.text || '选项 A' }, { id: 'B', text: '选项 B' }]
      }
    } else if (qType === 'trueFalse' && Array.isArray(q.options) && q.options.length === 2) {
      options = [
        { id: 'A', text: String((q.options[0] as Record<string, unknown>)?.text ?? '正确').trim() || '正确' },
        { id: 'B', text: String((q.options[1] as Record<string, unknown>)?.text ?? '错误').trim() || '错误' },
      ]
    }

    const usedParts = new Set<string>()
    let parts: Question['parts'] = []
    if (!isObj && Array.isArray(q.parts) && q.parts.length > 0) {
      parts = q.parts.slice(0, 40).map((partItem, pIdx) => {
        const p = (partItem && typeof partItem === 'object' ? partItem : {}) as Record<string, unknown>
        const pPoints = Math.max(0.5, round(Number(p.points) || 5))
        return {
          id: sanitizeKey(p.id, String.fromCharCode(97 + (pIdx % 26)), usedParts),
          prompt: String(p.prompt ?? `小问 ${pIdx + 1}`).trim(),
          points: pPoints,
          answer: String(p.answer ?? ''),
          rubric: String(p.rubric ?? ''),
        }
      })
    }
    if (qType === 'composite' && parts.length === 0) {
      qType = 'short'
    }

    const qPoints = parts.length > 0
      ? sum(parts.map(p => p.points))
      : Math.max(0.5, round(Number(q.points) || 5))
    const rawDiff = String(q.difficulty ?? '中等').trim()
    const difficulty = (validDifficulties.has(rawDiff) ? rawDiff : '中等') as Question['difficulty']
    const tags = Array.isArray(q.tags)
      ? q.tags.map(t => String(t ?? '').trim().slice(0, 160)).filter(Boolean).slice(0, 30)
      : []

    return {
      id: qId,
      type: qType,
      prompt: String(q.prompt ?? '').trim() || `第 ${idx + 1} 题`,
      points: qPoints,
      options,
      difficulty,
      tags,
      source: String(q.source ?? '').slice(0, 300),
      parts,
      answer: String(q.answer ?? ''),
      rubric: String(q.rubric ?? ''),
      media: q.media ?? [],
      graph: q.graph ?? undefined,
      ...(Array.isArray(q.citations) && q.citations.length ? { citations: q.citations } : {}),
    }
  })

  return questionSetSchema.parse({
    type: 'QuestionSet',
    schemaVersion: version,
    subject,
    chapter,
    section,
    exam: {
      id: examId,
      title,
      kind,
      ...(minutes ? { minutes } : {}),
      demo: false,
      questions,
    },
  })
}

export function normalizeAiQuestionSet(raw: unknown, scope?: QuestionSetScopeHint): QuestionSet[] {
  const unwrapped = (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? ((raw as Record<string, unknown>).questionSet ?? (raw as Record<string, unknown>).sets ?? (raw as Record<string, unknown>).questionSets ?? raw)
    : raw
  const list = Array.isArray(unwrapped) ? unwrapped : [unwrapped]
  if (!list.length || list.length > 30) throw new Error('模型返回的试卷数量无效（需为 1–30 份）。')
  const usedExams = new Set<string>(scope?.existingPaperIds ?? [])
  if (scope?.editingId) usedExams.delete(scope.editingId)
  return list.map(entry => {
    if (!entry || typeof entry !== 'object') throw new Error('模型返回的试卷结构不是对象。')
    return normalizeSingleSet(entry as Record<string, unknown>, scope, usedExams)
  })
}

export function normalizeAiGrade(
  attempt: Attempt,
  state: State,
  raw: unknown,
  gradedBy = 'DeepSeek (deepseek-flash)',
) {
  const obj = (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? (((raw as Record<string, unknown>).grade && typeof (raw as Record<string, unknown>).grade === 'object'
        ? (raw as Record<string, unknown>).grade
        : raw) as Record<string, unknown>)
    : {}
  const rawResults = Array.isArray(obj.results) ? obj.results : []
  if (!rawResults.length) throw new Error('模型未返回有效评分，请重新批改。')
  const byQuestion = new Map<string, Record<string, unknown>>()
  rawResults.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return
    const r = item as Record<string, unknown>
    const qId = typeof r.questionId === 'string' ? r.questionId.trim() : attempt.snapshot.exam.questions[idx]?.id
    if (qId && byQuestion.has(qId)) throw new Error(`模型重复返回了 ${qId} 的评分，请重新批改。`)
    if (qId) byQuestion.set(qId, r)
  })

  function readScore(value: unknown, label: string, max: number) {
    const n = typeof value === 'string' && value.trim() ? Number(value) : value
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`模型缺少 ${label} 的有效评分，请重新批改。`)
    return Math.min(max, Math.max(0, round(n)))
  }

  const results = attempt.snapshot.exam.questions.map(q => {
    const r = byQuestion.get(q.id) ?? {}
    const ans = attempt.answers[q.id] ?? blankAnswer()
    const answered = isAnswered(ans)
    const rawParts = Array.isArray(r.parts) ? r.parts : []
    const partMap = new Map<string, Record<string, unknown>>()
    const partsList = q.parts ?? []
    rawParts.forEach((p, idx) => {
      if (!p || typeof p !== 'object') return
      const po = p as Record<string, unknown>
      const pid = typeof po.id === 'string' ? po.id.trim() : partsList[idx]?.id
      if (pid && partMap.has(pid)) throw new Error(`模型重复返回了 ${q.id} 小问 ${pid} 的评分，请重新批改。`)
      if (pid) partMap.set(pid, po)
    })

    const parts = partsList.map(p => {
      const rp = partMap.get(p.id) ?? {}
      const scoreable = partScoreable(ans, p.id)
      return {
        id: p.id,
        score: scoreable ? readScore(rp.score, `${q.id} 小问 ${p.id}`, p.points) : 0,
        feedback: String(rp.feedback ?? (!scoreable ? '本小问未作答。' : '')),
      }
    })

    let score = 0
    if (partsList.length > 0) {
      score = sum(parts.map(p => p.score))
    } else if (answered) {
      score = readScore(r.score, q.id, q.points)
    }

    const toLabels = (arr: unknown, limit: number) =>
      Array.isArray(arr)
        ? arr.map(v => String(v ?? '').trim().slice(0, 160)).filter(Boolean).slice(0, limit)
        : []

    return {
      questionId: q.id,
      score,
      parts,
      correctAnswer: String(r.correctAnswer ?? q.answer ?? ''),
      explanation: String(r.explanation ?? ''),
      deductions: String(r.deductions ?? (!answered ? '本题未作答。' : '')),
      errorTypes: toLabels(r.errorTypes, 20),
      weakTags: toLabels(r.weakTags, 30),
    }
  })

  const candidate = {
    type: 'GradingResult' as const,
    schemaVersion: version,
    subjectId: attempt.snapshot.subject.id,
    examId: attempt.examId,
    attemptId: attempt.id,
    gradingId: id(),
    gradedBy: gradedBy.trim().slice(0, 160) || 'DeepSeek (deepseek-flash)',
    advice: String(obj.advice ?? ''),
    results,
  }
  return checkGrade(state, candidate)
}
