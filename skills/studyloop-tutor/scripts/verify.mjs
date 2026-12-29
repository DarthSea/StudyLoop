// Optional, offline V25 preflight. Never performs a tool call or writes student data.
import { isDeepStrictEqual as equal } from 'node:util'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function requireThat(condition, message) {
  if (!condition) throw new Error(message)
}
const text = s => typeof s === 'string' && s.trim().length > 0
const key = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(s) && !['constructor','prototype'].includes(s)
const list = a => Array.isArray(a)
const sameKeys = (items, ids) => list(items) && equal([...items].sort(), [...ids].sort())
const allowed = (obj, names) => Object.keys(obj).every(k => names.split(' ').includes(k))
function unique(items, field = 'id') {
  requireThat(list(items) && items.every(x => key(x[field])) &&
    new Set(items.map(x => x[field])).size === items.length, '编号缺失、无效或重复')
}
function cents(n, positive = false) {
  const v = Math.round(n * 100)
  requireThat(Number.isFinite(n) && v / 100 === n && n >= 0 && (!positive || n > 0), '分值无效')
  return v
}
function questions(items) {
  unique(items)
  requireThat(items.length >= 1 && items.length <= 500, '题数无效')
  let max = 0
  for (const q of items) {
    const points = cents(q.points, true), parts = q.parts ?? []
    unique(parts)
    requireThat(text(q.prompt) && (q.type !== 'composite' || parts.length), '缺题干或小问')
    requireThat(!parts.length || parts.reduce((s,p) => s + cents(p.points, true), 0) === points, '小问分值不符')
    max += points
  }
  return max / 100
}

const types = ['single','multiple','trueFalse','blank','short','calculation','proof','programming','composite']
export function checkExercise({questionSet: set, citations = [], mode = 'practice'}) {
  requireThat(['practice','exam'].includes(mode), '作答模式不明')
  requireThat(set.type === 'QuestionSet' && set.schemaVersion === 1 &&
    allowed(set, 'type schemaVersion subject chapter section exam') &&
    allowed(set.exam, 'id title kind minutes questions') && key(set.exam.id) && text(set.exam.title), '题卷字段无效')
  for (const item of [set.subject, set.chapter, set.section])
    requireThat(allowed(item, 'id name') && key(item.id) && text(item.name), '目录不完整')
  const items = set.exam.questions, max = questions(items)
  for (const q of items) {
    requireThat(allowed(q, 'id type prompt points options parts difficulty tags source citations hints media graph'), '题目含答案或非题面字段')
    for (const p of q.parts ?? []) requireThat(text(p.prompt) && allowed(p, 'id prompt points hints'), '小问含答案或非题面字段')
    requireThat(types.includes(q.type), '未知题型')
    const objective = ['single','multiple','trueFalse'].includes(q.type)
    requireThat(!(objective && q.parts?.length) && !(!objective && q.options?.length), '选项或小问与题型不符')
    for (const part of [q, ...(q.parts ?? [])]) {
      if (part.hints !== undefined)
        requireThat(mode === 'practice' && list(part.hints) && part.hints.length === 3 &&
          part.hints.every(s => text(s) && s.length <= 500), '提示数量、长度或模式错误')
    }
    const options = q.options ?? []
    unique(options)
    requireThat(options.every(o => allowed(o, 'id text') && /^[A-Z]$/.test(o.id) && text(o.text)), '选项无效或含标记')
    if (['single','multiple'].includes(q.type)) requireThat(options.length >= 2, '选项不足')
    if (q.type === 'trueFalse' && options.length)
      requireThat(sameKeys(options.map(o => o.id), ['A','B']), '判断题选项无效')
    for (const img of q.media ?? [])
      requireThat(allowed(img, 'alt dataUrl') && text(img.alt) &&
        /^data:image\/(png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/.test(img.dataUrl), '题图须内嵌且无额外标记')
    if (q.graph) {
      requireThat(allowed(q.graph, 'nodes edges caption') && list(q.graph.nodes) && list(q.graph.edges) &&
        q.graph.nodes.every(n => allowed(n, 'id label x y')) && q.graph.edges.every(e => allowed(e, 'from to label directed')), '图结构含额外字段')
    }
    for (const ref of q.citations ?? [])
      requireThat(citations.some(c => equal(c, ref)), '引用与已读位置不符')
  }
  return {questions:items.length, max}
}

const instruction = '逐页按顺序拼接题目和作答原文。手写图按题号、小问 ID 核对。'
const binding = ['subjectId','examId','attemptId','gradingId']
function resultOf(result) {
  requireThat(result && !result.isError && !result.error && result.structuredContent, '缺少成功回执')
  return result.structuredContent
}
function bindingMatches(ids, summary) {
  for (const field of binding)
    requireThat(key(summary[field]) && (ids[field] === summary[field] ||
      (['subjectId','examId'].includes(field) && ids[field] === undefined)), '批改编号或试卷不匹配')
}
function linesFromPages(pages, ids) {
  requireThat(list(pages) && pages.length > 0 && ids, '缺少页或编号')
  const first = resultOf(pages[0])
  bindingMatches(ids, first)
  requireThat(first.type === 'AnswerSubmission' && first.schemaVersion === 1 &&
    first.pageCount === pages.length && Number.isInteger(first.imageCount) &&
    first.imageCount >= 0 && first.imageCount <= pages.length, '页数或图数不符')
  requireThat(first.alreadyGraded === false, '已批改或状态不明，先查原记录')
  const chunks = [], images = []
  for (const [i, page] of pages.entries()) {
    const h = resultOf(page), blocks = page.content, n = i + 1
    requireThat(equal(h, {...first, page:n, nextPage:n === pages.length ? null : n + 1}), '跨卷、缺页、乱序或状态改变')
    requireThat(list(blocks) && blocks[0]?.type === 'text' && text(blocks[0].text), '缺少原文')
    const [header, notice, ...raw] = blocks[0].text.split('\n')
    requireThat(equal(JSON.parse(header), h) && notice === instruction && raw.length, '分页首部或协议不匹配')
    chunks.push(raw.join('\n'))
    const hasImage = n <= h.imageCount
    requireThat(blocks.length === (hasImage ? 3 : 1), '图片或标签缺失')
    if (hasImage) {
      const [, label, photo] = blocks
      requireThat(label.type === 'text' && text(label.text) && photo.type === 'image' &&
        /^image\/(png|jpeg|webp|gif|avif)$/.test(photo.mimeType) && text(photo.data) &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(photo.data), '图片载荷不可用')
      images.push({page:n, label:label.text})
    }
  }
  const rows = chunks.join('').split('\n').map(line => JSON.parse(line))
  requireThat(rows.length === first.questions && questions(rows.map(r => r.question)) === first.maxScore, '原文题数或满分不符')
  return {rows, images, summary:first}
}

export function assemble({pages, ids}) {
  const result = linesFromPages(pages, ids)
  const {rows, images} = result
  let i = 0
  function expectImages(refs, prefix) {
    requireThat(list(refs), '缺少作答图清单')
    for (const ref of refs) {
      const label = prefix + ' 手写图 ' + ref.id + ' 旋转 ' + ref.rotation + '°'
      requireThat(key(ref.id) && [0,90,180,270].includes(ref.rotation) && images[i++]?.label === label, '手写图与题号、小问、编号或方向不符')
    }
  }
  for (const {question:q, answer:a} of rows) {
    const parts = q.parts ?? []
    requireThat(a && typeof a.text === 'string' && list(a.selected) && a.parts &&
      a.selected.every(id => q.options.some(o => o.id === id)) &&
      sameKeys(Object.keys(a.parts), parts.map(p => p.id)) &&
      parts.every(p => typeof a.parts[p.id]?.text === 'string'), '作答、小问或选项不完整')
    // V25 removes media from the text. Only the ordered caption and image remain.
    let j = 1
    while (images[i]?.label.startsWith(q.id + ' 题图 ')) {
      requireThat(images[i++].label.startsWith(q.id + ' 题图 ' + j++ + ' '), '题图序号错误')
    }
    expectImages(a.images, q.id + ' 整题')
    for (const p of parts) expectImages(a.parts[p.id].images, q.id + ' 小问 ' + p.id)
  }
  requireThat(i === images.length, '有多余或错位的图片')
  return result
}

const written = a => text(a.text) || a.images.length > 0
export function checkGrade(input) {
  const {rows, images, summary:h} = assemble(input)
  const {grade:g, reviewedPages = []} = input
  requireThat(sameKeys(reviewedPages, images.map(x => x.page)), '尚未逐页确认看清图片')
  requireThat(g?.type === 'GradingResult' && g.schemaVersion === 1 &&
    allowed(g, 'type schemaVersion subjectId examId attemptId gradingId gradedBy advice results'), '评分字段不符')
  bindingMatches(g, h)
  requireThat(g.subjectId === h.subjectId && g.examId === h.examId, '评分缺少科目或试卷')
  unique(g.results, 'questionId')
  requireThat(sameKeys(g.results.map(r => r.questionId), rows.map(r => r.question.id)), '评分题号不全')
  let total = 0
  for (const {question:q, answer:a} of rows) {
    const r = g.results.find(x => x.questionId === q.id)
    const score = cents(r.score), whole = written(a) || a.selected.length > 0
    requireThat(score <= cents(q.points) && (whole || Object.values(a.parts).some(written) || !score), '超分或未答得分')
    requireThat(allowed(r, 'questionId score parts correctAnswer explanation deductions errorTypes weakTags') &&
      list(r.errorTypes) && list(r.weakTags) && text(r.correctAnswer) && text(r.explanation) &&
      (score === cents(q.points) || text(r.deductions)), '评分字段不全或缺少扣分依据')
    unique(r.parts)
    const parts = q.parts ?? []
    requireThat(sameKeys(r.parts.map(p => p.id), parts.map(p => p.id)), '小问评分不全')
    let subtotal = 0
    for (const part of parts) {
      const p = r.parts.find(x => x.id === part.id), s = cents(p.score)
      requireThat(allowed(p, 'id score feedback') && text(p.feedback) && s <= cents(part.points) && (!s || written(a) || written(a.parts[p.id])), '小问缺反馈、超分或未答得分')
      subtotal += s
    }
    requireThat(!parts.length || subtotal === score, '小问合计不等于题分')
    total += score
  }
  return {total:total / 100, max:h.maxScore}
}

export function checkReceipt(input) {
  const score = checkGrade(input), saved = resultOf(input.receipt)
  requireThat(saved.attemptId === input.ids.attemptId && saved.gradingId === input.ids.gradingId &&
    saved.total === score.total && saved.max === score.max && typeof saved.duplicate === 'boolean', '保存回执不匹配')
  return {...score, duplicate:saved.duplicate}
}

function verify(input) {
  switch (input.action) {
    case 'exercise': return checkExercise(input)
    case 'pages': {
      const {summary, images} = assemble(input)
      return {questions:summary.questions, max:summary.maxScore, imagePages:images.map(x => x.page)}
    }
    case 'grade': return checkGrade(input)
    case 'receipt': return checkReceipt(input)
    default: throw new Error('检查类型无效')
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify({ok:true, ...verify(JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, '')))}))
  } catch (err) {
    // Do not echo parser errors containing private snippets.
    console.error(err.constructor === Error ? err.message : '输入不完整或格式无效')
    process.exitCode = 1
  }
}
