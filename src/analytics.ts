import { correctionsFor, isAnswered, latestGrade, maxScore, sum, type Attempt, type Question, type State, type StatsFilter } from './model'

export type Row = ReturnType<typeof learningRows>[number]

export function withinDays(date: string, days: string) {
  return !days || Date.parse(date) >= Date.now() - Number(days) * 86400_000
}

export function learningRows(state: State, filter: StatsFilter) {
  const misses = new Map<string, number>()
  for (const attempt of state.attempts) {
    for (const result of latestGrade(state, attempt.id)?.results ?? []) {
      const q = attempt.snapshot.exam.questions.find(q => q.id === result.questionId)!
      if (result.score < q.points) {
        const key = qIdentity(attempt, q)
        misses.set(key, (misses.get(key) ?? 0) + 1)
      }
    }
  }
  return state.attempts.flatMap(attempt => {
    const scope = attempt.snapshot
    if (filter.subjectId && scope.subject.id !== filter.subjectId || filter.chapterId && scope.chapter.id !== filter.chapterId ||
        filter.sectionId && scope.section.id !== filter.sectionId || filter.paperId && scope.exam.id !== filter.paperId ||
        !withinDays(attempt.submittedAt ?? attempt.updatedAt, filter.days)) return []
    const grade = latestGrade(state, attempt.id)
    return scope.exam.questions.flatMap(q => {
      const answer = attempt.answers[q.id]
      const result = grade?.results.find(r => r.questionId === q.id)
      const wrong = Boolean(result && result.score < q.points)
      const corrections = correctionsFor(state, attempt.id, q.id)
      const times = misses.get(qIdentity(attempt, q)) ?? 0
      const status = corrections.at(-1)?.state ?? (times > 1 ? '多次出错' : '待订正')
      if (filter.type && q.type !== filter.type || filter.difficulty && q.difficulty !== filter.difficulty ||
          filter.tag && ![...q.tags, ...(result?.weakTags ?? [])].includes(filter.tag) || filter.error && !result?.errorTypes.includes(filter.error) ||
          filter.status && (!wrong || (filter.status === '未掌握' ? status === '已掌握' : filter.status === '多次出错' ? times < 2 && status !== '多次出错' : status !== filter.status))) return []
      return [{ attempt, q, answer, result, wrong, corrections, status, times }]
    })
  })
}

export function matchesSearch(row:Row, search:string) {
  const query=search.trim().toLocaleLowerCase()
  if(!query)return true
  const {subject,chapter,section,exam}=row.attempt.snapshot
  return [subject.name,chapter.name,section.name,exam.title,row.q.prompt,...row.q.tags,
    ...(row.result?.weakTags??[]),...(row.result?.errorTypes??[])]
    .some(s=>s.toLocaleLowerCase().includes(query))
}

export function qIdentity(attempt: Attempt, q: Question) {
  return `${attempt.retryOf ?? attempt.examId}/${q.id}`
}

export function summarize(rows: Row[], state: State) {
  const graded = rows.filter(row => row.result)
  const wrong = graded.filter(row => row.wrong)
  const correct = graded.filter(row => !row.wrong && isAnswered(row.answer)).length
  const repaired = wrong.filter(row => ['已订正', '待复习', '已掌握'].includes(row.status)).length
  const attempted = rows.filter(row => isAnswered(row.answer)).length
  const byTopic = new Map<string, { subject: string; topic: string; scores: number[]; repeats: number; seen: Set<string> }>()
  const byError = new Map<string, number>()
  const chapters = new Map<string, { name: string; subject: string; scores: number[] }>()
  const subjects = new Map<string, { name: string; attempts: number; graded: number; correct: number }>()
  for (const { q, attempt, answer, result } of rows) {
    const key = attempt.snapshot.subject.id
    const count = subjects.get(key) ?? { name: attempt.snapshot.subject.name, attempts: 0, graded: 0, correct: 0 }
    count.attempts += Number(isAnswered(answer))
    count.graded += Number(Boolean(result))
    count.correct += Number(Boolean(result && result.score === q.points && isAnswered(answer)))
    subjects.set(key, count)
  }
  for (const { q, attempt, result } of graded) {
    const score = result!.score / q.points
    const section = attempt.snapshot.chapter
    const chapter = chapters.get(section.id) ?? { name: section.name, subject: attempt.snapshot.subject.name, scores: [] }
    chapter.scores.push(score)
    chapters.set(section.id, chapter)
    for (const error of result!.errorTypes) byError.set(error, (byError.get(error) ?? 0) + 1)
    for (const label of new Set([...q.tags, ...result!.weakTags])) {
      const key = `${attempt.snapshot.subject.id}/${label}`
      const t = byTopic.get(key) ?? { subject: attempt.snapshot.subject.name, topic: label, scores: [], repeats: 0, seen: new Set() }
      const identity = qIdentity(attempt, q)
      if (t.seen.has(identity)) t.repeats++
      t.seen.add(identity)
      t.scores.push(score)
      byTopic.set(key, t)
    }
  }
  const topics = [...byTopic.values()].map(({ scores, seen, ...topic }) => {
    const recent = scores.slice(-3)
    const mastery = Math.round(recent.reduce((a, b) => a + b, 0) / recent.length * 100)
    return { ...topic, mastery, attempts: scores.length, uniqueQuestions: seen.size, recent: recent.map(n => Math.round(n * 100)), status: scores.length < 2 ? '样本较少' : mastery >= 85 ? '已掌握' : mastery >= 60 ? '需巩固' : '优先复习' }
  }).sort((a, b) => a.mastery - b.mastery)
  const scopedAttempts = [...new Map(rows.map(row => [row.attempt.id, row.attempt])).values()]
  const trend = scopedAttempts.flatMap(attempt => {
    const grade = latestGrade(state, attempt.id)
    if (!grade) return []
    return [{ id: attempt.id, title: attempt.snapshot.exam.title, mode: attempt.mode, date: attempt.submittedAt!, score: sum(grade.results.map(r => r.score)), max: maxScore(attempt.snapshot), demo: attempt.snapshot.exam.demo, subject: attempt.snapshot.subject.name }]
  }).sort((a, b) => a.date.localeCompare(b.date))
  return {
    graded: graded.length, correct, attempted, wrong: wrong.length, repaired, topics, trend,
    timeMs: scopedAttempts.reduce((sum, a) => sum + a.elapsedMs, 0),
    subjects: [...subjects.values()],
    chapters: [...chapters.values()].map(({ scores, ...chapter }) => ({ ...chapter, count: scores.length, average: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length * 100) })),
    errorTypes: [...byError].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
  }
}

