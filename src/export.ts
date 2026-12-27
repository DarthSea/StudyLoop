import { zipSync, strToU8 } from 'fflate'
import { blankAnswer, isAnswered, maxScore, now, optionsFor, submissionSchema, version, type Attempt, type Question, type State } from './model'
import { analysisPrompt, gradingPrompt, questionPrompt } from './protocol'
import { summarize, type Row } from './analytics'
import { getImages } from './storage'
import { hintReport } from './hintModel'

export const stringify = (value: unknown) => JSON.stringify(value, null, 2)
const utf8 = 'charset=utf-8'
export const imageBytes = (dataUrl: string) => Uint8Array.from(atob(dataUrl.split(',')[1]), c => c.charCodeAt(0))
const ext = (dataUrl: string) => dataUrl.split(/[;/]/)[1].replace('jpeg', 'jpg')
const safeName = (value: string) => value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 80)

export function download(name: string, content: string | Uint8Array, mime = `text/plain;${utf8}`) {
  const object = URL.createObjectURL(new Blob([typeof content === 'string' ? content : new Uint8Array(content)], { type: mime }))
  const link = Object.assign(document.createElement('a'), { href: object, download: safeName(name) })
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(object), 30000)
}

export function downloadJSON(name: string, value: unknown) {
  download(name, stringify(value), `application/json;${utf8}`)
}

export async function copy(text: string) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return } catch { /* fallback for private frames */ }
  }
  const field = document.createElement('textarea')
  field.value = text
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.appendChild(field)
  field.select()
  const ok = document.execCommand('copy')
  field.remove()
  if (!ok) throw new Error('浏览器拒绝剪贴板操作，请下载对应文件。')
}

export async function submission(attempt: Attempt) {
  if(!attempt.submittedAt)throw Error('交卷后才能导出含解答的答卷。')
  const answers = Object.values(attempt.answers)
  const data = await getImages(answers.flatMap(a => [...a.images, ...Object.values(a.parts).flatMap(p => p.images)]).map(image => image.id))
  const resolveImage = (img: { id: string; name: string; rotation: number }) => {
    const dataUrl = data.get(img.id)
    if (!dataUrl) throw new Error(`图片 ${img.name} 无法读出。`)
    return { ...img, dataUrl, path: `images/${img.id}.${ext(dataUrl)}` }
  }
  return submissionSchema.parse({
    type: 'AnswerSubmission' as const, schemaVersion: version, subjectId: attempt.snapshot.subject.id, examId: attempt.examId,
    attemptId: attempt.id, set: attempt.snapshot, mode: attempt.mode, startedAt: attempt.startedAt, submittedAt: attempt.submittedAt,
    elapsedMs: attempt.elapsedMs, exportedAt: now(), maxScore: maxScore(attempt.snapshot),
    answers: attempt.snapshot.exam.questions.map(q => {
      const a = attempt.answers[q.id] ?? blankAnswer()
      return { questionId: q.id, unanswered: !isAnswered(a), text: a.text, selected: a.selected, images: a.images.map(resolveImage),
        parts: q.parts.map(p => ({ id: p.id, text: a.parts[p.id]?.text ?? '', images: a.parts[p.id]?.images.map(resolveImage) ?? [] })) }
    }), gradingPrompt: gradingPrompt + (attempt.hintLog ? "\n\n以下提示记录仅用于学习分析，不影响原评分标准：\n"+hintReport(attempt) : ""),
  })
}

export type Submission = Awaited<ReturnType<typeof submission>>
export const figures = (q: Question, images: 'embed' | 'copy' | 'zip' = 'embed') => [
  ...(q.graph ? [`\n图形数据（顶点与边）：\n\`\`\`json\n${stringify(q.graph)}\n\`\`\``] : []),
  ...q.media.map((image, i) => {
    if (images === 'copy') return `\n题图 ${i + 1}（${image.alt}）：见同时上传的 PDF 或 ZIP。`
    if (images === 'zip') return `![${image.alt}](question-images/${q.id}-${i + 1}.${ext(image.dataUrl)})`
    return `![${image.alt}](${image.dataUrl})`
  }),
].join('\n')

export function submissionMarkdown(doc: Submission, images: 'embed' | 'copy' | 'zip' = 'embed') {
  const set = doc.set
  const pictures = (files: Submission['answers'][number]['images']) => files.map(image => {
    const note = `${image.name}（ID ${image.id}，旋转 ${image.rotation}°）`
    return images === 'copy' ? `- 手写图片 ${note}：见同时上传的 PDF 或 ZIP。` : `![${note}](${images === 'zip' ? image.path : image.dataUrl})`
  }).join('\n')
  return [
    `# ${set.exam.title}\n\n科目：${set.subject.name}（${set.subject.id}）\n章节：${set.chapter.name} / ${set.section.name}\n试卷 ID：${doc.examId}\n答卷 ID：${doc.attemptId}\n类型：${set.exam.kind} / ${doc.mode === 'exam' ? '考试' : '练习'}\n总分：${doc.maxScore}\n未答题数：${doc.answers.filter(a => a.unanswered).length}\n开始：${doc.startedAt}\n交卷：${doc.submittedAt ?? '未交卷'}\n答题时间：${Math.ceil(doc.elapsedMs / 1000)} 秒\n\n## 批改要求\n\n${doc.gradingPrompt}`,
    ...set.exam.questions.map((q, i) => {
      const a = doc.answers[i]
      const choice = optionsFor(q)
      return [
        `## 第 ${i + 1} 题 · ${q.id} · ${q.points} 分\n\n题型：${q.type}　难度：${q.difficulty}\n\n标签：${q.tags.join('、') || '—'}　来源：${q.source || '—'}\n\n${q.prompt}`,
        figures(q, images), choice.map(option => `- ${option.id}. ${option.text}`).join('\n'),
        `**我的答案（${a.unanswered ? '未作答' : '已作答'}）**\n\n${a.selected.join('、')}${a.selected.length && a.text ? '\n\n' : ''}${a.text}`,
        pictures(a.images),
        ...q.parts.map((part, j) => `### 小问 ${part.id}（${part.points} 分）\n\n${part.prompt}\n\n**作答**　${a.parts[j].text || (a.parts[j].images.length ? '见本小问图片' : a.images.length ? '见整题图片' : '未作答')}\n\n${pictures(a.parts[j].images)}\n\n${part.answer ? '参考答案：' + part.answer : ''}\n\n${part.rubric ? '评分标准：' + part.rubric : ''}`),
        q.answer && `**参考答案**\n\n${q.answer}`,
        q.rubric && `**评分标准**\n\n${q.rubric}`,
      ].filter(Boolean).join('\n\n')
    }),
  ].join('\n\n') + '\n'
}

export async function exportSubmission(attempt: Attempt, format: 'json' | 'md' | 'zip' | 'copy') {
  const doc = await submission(attempt)
  const base = safeName(attempt.snapshot.exam.title)
  if (format === 'copy') {
    await copy(submissionMarkdown(doc, 'copy'))
    return doc.answers.some(a => a.images.length || a.parts.some(p => p.images.length)) || doc.set.exam.questions.some(q => q.media.length)
  }
  if (format === 'json') downloadJSON(`${base}-答卷.json`, doc)
  if (format === 'md') download(`${base}-答卷.md`, submissionMarkdown(doc), `text/markdown;${utf8}`)
  if (format === 'zip') {
    const files: Record<string, Uint8Array> = {
      'answer-submission.json': strToU8(stringify(doc)),
      'grading-request.md': strToU8(submissionMarkdown(doc, 'zip')),
    }
    for (const answer of doc.answers) for (const image of [...answer.images, ...answer.parts.flatMap(p => p.images)]) {
      files[image.path ?? `images/${image.id}.${ext(image.dataUrl)}`] = imageBytes(image.dataUrl)
    }
    for (const q of doc.set.exam.questions) q.media.forEach((img, i) => { files[`question-images/${q.id}-${i + 1}.${ext(img.dataUrl)}`] = imageBytes(img.dataUrl) })
    download(`${base}-答卷.zip`, zipSync(files), 'application/zip')
  }
  return false
}

export type BatchMode = 'full' | 'wrong' | 'stats'
export async function batchPayload(state: State, input: Row[], mode: BatchMode, selection: string[], weakOnly = false) {
  const scoped = selection.length ? input.filter(row => selection.includes(row.attempt.examId)) : input
  const rows = mode === 'wrong' ? scoped.filter(row => row.wrong) : scoped
  const statistics = summarize(rows, state)
  if (mode === 'stats' && weakOnly) statistics.topics = statistics.topics.filter(topic => topic.status === '需巩固' || topic.status === '优先复习')
  const base = { type: 'StudyLoopAnalysis', schemaVersion: version, exportedAt: now(), mode, statistics, analysisPrompt }
  if (mode === 'stats') return base
  const wanted = rows.flatMap(r => [
    ...(r.answer?.images ?? []), ...Object.values(r.answer?.parts ?? {}).flatMap(p => p.images),
    ...r.corrections.flatMap(c => c.images),
  ])
  const data = await getImages(wanted.map(p => p.id))
  if (wanted.some(p => !data.has(p.id))) throw new Error('批量导出缺少图片。')
  const resolved = <T extends { id: string }>(image: T) => ({ ...image, dataUrl: data.get(image.id) })
  return {
    ...base,
    records: rows.map(({ attempt, q, answer, result, status, times, corrections }) => ({
      subject: attempt.snapshot.subject, chapter: attempt.snapshot.chapter, section: attempt.snapshot.section,
      examId: attempt.examId, title: attempt.snapshot.exam.title, demo: attempt.snapshot.exam.demo,
      attemptId: attempt.id, startedAt: attempt.startedAt, submittedAt: attempt.submittedAt, elapsedMs: attempt.elapsedMs,
      question: q, options: optionsFor(q), unanswered: !isAnswered(answer),
      answer: answer && { ...answer, images: answer.images.map(resolved), parts: Object.fromEntries(Object.entries(answer.parts).map(([id, value]) => [id, { ...value, images: value.images.map(resolved) }])) },
      grade: result, status: result && status, times, corrections: corrections.map(({ink:_ink,...correction}) => ({ ...correction, images: correction.images.map(resolved) })),
    })),
    gradingHistory: state.grades.filter(g => rows.some(r => r.attempt.id === g.attemptId)).map(g => ({
      ...g, results: g.results.filter(result => rows.some(r => r.attempt.id === g.attemptId && r.q.id === result.questionId)),
    })),
  }
}

export function analysisText(payload: Awaited<ReturnType<typeof batchPayload>>) {
  return `# StudyLoop 学习分析\n\n${analysisPrompt}\n\n${questionPrompt}\n\n## 数据\n\n\`\`\`json\n${stringify(payload)}\n\`\`\``
}

