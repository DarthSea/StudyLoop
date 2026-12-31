import { z } from 'zod'
import { RequestError } from './review'
import {
  DEFAULT_AI_MODEL, buildDeepSeekPayload, normalizeBaseUrl, sameAiEndpoint,
  reasoningEffortSchema, redactSecrets, type AiMessage,
} from '../src/aiCore'
import type { Environment } from './studyloop'

const maxAiBytes = 12_000_000

const textPartSchema = z.object({
  type: z.literal('text'),
  text: z.string().max(400_000),
})
const imagePartSchema = z.object({
  type: z.literal('image_url'),
  image_url: z.object({
    url: z.string().max(10_000_000).regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/, 'VLM 图片仅支持 PNG、JPEG、WebP 或 GIF Base64 Data URL。'),
    detail: z.enum(['auto', 'low', 'high']).optional(),
  }),
})
const messageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.union([
    z.string().max(400_000),
    z.array(z.discriminatedUnion('type', [textPartSchema, imagePartSchema])).min(1).max(1024),
  ]),
})

const aiRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({
    action: z.literal('chat'),
    baseUrl: z.string().max(320).optional(),
    apiKey: z.string().max(320).optional(),
    modality: z.enum(['llm', 'vlm']).default('llm'),
    model: z.string().trim().max(120).optional(),
    reasoningEffort: reasoningEffortSchema.default('low'),
    jsonMode: z.boolean().optional(),
    maxTokens: z.number().int().min(16).max(65536).optional(),
    messages: z.array(messageSchema).min(1).max(40),
  }),
])

export async function readAiJson(request: Request): Promise<unknown> {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError('请求内容须为 application/json。', 415)
  }
  const oversized = () => new RequestError('AI 请求内容过大，请减少单次上传的图片数量。', 413)
  if (Number(request.headers.get('Content-Length')) > maxAiBytes) throw oversized()
  const reader = request.body?.getReader()
  if (!reader) throw new RequestError('缺少 JSON 请求体。', 400)
  const decoder = new TextDecoder()
  let bytes = 0
  let body = ''
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > maxAiBytes) {
        await reader.cancel()
        throw oversized()
      }
      body += decoder.decode(chunk.value, { stream: true })
    }
  } finally {
    reader.releaseLock()
  }
  try {
    return JSON.parse(body + decoder.decode()) as unknown
  } catch {
    throw new RequestError('JSON 格式无效。', 400)
  }
}

function mapUpstreamStatus(status: number, rawMessage: string, key: string): RequestError {
  const safe = redactSecrets(rawMessage, key).slice(0, 360)
  if (status === 401 || status === 403) {
    return new RequestError('API 密钥无效或已过期，请在「设置与备份 → AI 模型对接」核对密钥。', 400)
  }
  if (status === 402) {
    return new RequestError('DeepSeek 账户余额不足，请充值或更换 API 密钥后再试。', 400)
  }
  if (status === 429) {
    return new RequestError('模型调用频率受限或并发较高，请稍候数秒再试。', 429)
  }
  if (status >= 400 && status < 500) {
    return new RequestError(`模型请求参数错误：${safe || '请检查模型名称与输入内容。'}`, 400)
  }
  return new RequestError(`上游模型服务暂不可用（HTTP ${status}），请稍后重试。`, 502)
}

export async function aiApi(raw: unknown, env: Environment) {
  const parsed = aiRequestSchema.safeParse(raw)
  if (!parsed.success) {
    throw new RequestError(parsed.error.issues[0]?.message || 'AI 请求参数格式无效。', 400)
  }
  const allowLocal = env.STUDYLOOP_ALLOW_LOCAL_AI === '1'
  let defaultBaseUrl: string
  try {
    defaultBaseUrl = normalizeBaseUrl(env.DEEPSEEK_BASE_URL, allowLocal)
  } catch {
    throw new RequestError('服务端 AI 接口地址配置无效。', 500)
  }
  const defaultModel = env.DEEPSEEK_MODEL?.trim() || DEFAULT_AI_MODEL
  const serverKey = env.DEEPSEEK_API_KEY?.trim() || ''

  if (serverKey && (defaultBaseUrl.includes(serverKey) || defaultModel.includes(serverKey))) {
    throw new RequestError('服务端 AI 配置包含敏感信息，请检查接口地址和模型名称。', 500)
  }

  if (parsed.data.action === 'status') {
    return {
      serverKeyConfigured: Boolean(serverKey),
      defaultBaseUrl,
      defaultLlmModel: defaultModel,
      defaultVlmModel: defaultModel,
    }
  }

  const clientKey = parsed.data.apiKey?.trim()
  const apiKey = clientKey || serverKey
  if (!apiKey) {
    throw new RequestError('尚未配置 DeepSeek API 密钥。请前往「设置与备份 → AI 模型对接」填写密钥。', 400)
  }
  let upstreamBase: string
  try {
    upstreamBase = normalizeBaseUrl(parsed.data.baseUrl || defaultBaseUrl, allowLocal)
  } catch (error) {
    throw new RequestError(error instanceof Error ? error.message : 'AI 接口地址无效。', 400)
  }

  // A caller may choose an arbitrary provider only with their own credentials.
  if (!clientKey && !sameAiEndpoint(upstreamBase, defaultBaseUrl)) {
    throw new RequestError('自定义 AI 接口地址请使用本机 API 密钥。', 400)
  }

  const payload = buildDeepSeekPayload({
    model: parsed.data.model || defaultModel,
    messages: parsed.data.messages as AiMessage[],
    reasoningEffort: parsed.data.reasoningEffort,
    jsonMode: parsed.data.jsonMode,
    maxTokens: parsed.data.maxTokens,
  })

  const fetcher = env.aiFetch ?? fetch
  let response: Response
  try {
    response = await fetcher(`${upstreamBase}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120_000),
    })
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    throw new RequestError(
      timedOut ? '等待模型响应超时，请缩短题目数量或将推理模式调为「均衡思考 / 极速直出」。' : '无法连接到 AI 模型接口，请检查网络或接口地址。',
      502,
    )
  }

  const data = await response.json().catch(() => null) as Record<string, unknown> | null
  if (!response.ok) {
    const errObj = (data?.error && typeof data.error === 'object' ? data.error : null) as Record<string, unknown> | null
    const detail = typeof errObj?.message === 'string' ? errObj.message : typeof data?.error === 'string' ? data.error : ''
    throw mapUpstreamStatus(response.status, detail, apiKey)
  }
  if (!data) throw new RequestError('上游模型未返回有效 JSON，请检查接口地址或稍后重试。', 502)
  if (JSON.stringify(data).includes(apiKey)) throw new RequestError('上游模型响应包含敏感信息，已拦截。', 502)

  const choices = Array.isArray(data?.choices) ? data.choices : []
  const first = (choices[0] && typeof choices[0] === 'object' ? choices[0] : {}) as Record<string, unknown>
  const message = (first.message && typeof first.message === 'object' ? first.message : {}) as Record<string, unknown>
  const content = typeof message.content === 'string' ? message.content : ''
  if (!content.trim()) {
    throw new RequestError('模型返回内容为空，请重试。', 502)
  }
  const reasoning = typeof message.reasoning_content === 'string' ? message.reasoning_content : undefined
  const model = typeof data?.model === 'string' ? data.model : String(payload.model)

  return {
    content,
    ...(reasoning ? { reasoning } : {}),
    model,
    usage: data?.usage ?? null,
  }
}
