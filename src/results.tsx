import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ChevronRight, Clipboard, FileCheck2, FileJson, History, Pencil, RotateCcw, Upload } from 'lucide-react'
import { useApp } from './context'
import { checkGrade, correctionsFor, formatDate, formatError, gradeSchema, gradeStatus, id, isAnswered, maxScore, names, now, optionsFor, parseInput, sum, type Attempt, type Correction, type Grade, type ImageRef, type Question } from './model'
import { Badge, Editor, Empty, ImageGallery, Markdown, Modal, Notice, QuestionBody, type NewImage } from './ui'
import { copy, stringify } from './export'
import { AnswerExport } from './attempt'
import { ReviewStatus } from './review'
import { partScoreable, reviewStates } from './model'

function gradeTemplate(attempt: Attempt): Grade {
  return gradeSchema.parse({
    type: 'GradingResult', schemaVersion: 1, subjectId: attempt.snapshot.subject.id, examId: attempt.examId, attemptId: attempt.id,
    gradingId: id(), results: attempt.snapshot.exam.questions.map(q => ({
      questionId: q.id, score: 0, parts: q.parts.map(p => ({ id: p.id, score: 0 })),
    })),
  })
}

export function ResultsPage({ attemptId, tab }: { attemptId?: string; tab: string }) {
  const { state, go } = useApp()
  const [subject, filterSubject] = useState('')
  const [status, filterStatus] = useState('')
  const entries = [...state.attempts].reverse().filter(a => (!subject || a.snapshot.subject.id === subject)
    && (!status || (status === 'draft' ? !a.submittedAt : status === 'waiting' ? a.submittedAt && !state.grades.some(g => g.attemptId === a.id) : state.grades.some(g => g.attemptId === a.id))))
  const current = state.attempts.find(a => a.id === attemptId)
  if (current?.submittedAt) return <AttemptResults key={current.id} attempt={current} initial={tab} />
  return <>
    <div className="page-title"><div><h1>成绩与批改</h1><p>查看交卷记录，导入批改，追踪每次评分。</p></div></div>
    <section className="card flow">
      <div className="toolbar wrap"><h2>答卷记录</h2><div className="actions">
        <select aria-label="筛选科目" value={subject} onChange={e => filterSubject(e.target.value)}><option value="">全部科目</option>{state.subjects.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}</select>
        <select aria-label="筛选答卷状态" value={status} onChange={e => filterStatus(e.target.value)}><option value="">全部状态</option><option value="draft">作答中</option><option value="waiting">待批改</option><option value="graded">已批改</option></select>
      </div></div>
      {!entries.length && <Empty icon={<FileCheck2 size={23} />} title="没有符合条件的答卷" text="从题库开始答题，交卷后可在这里导入 AI 批改。" />}
      <div className="paper-list">{entries.map(a => {
        const grades = state.grades.filter(g => g.attemptId === a.id)
        const last = grades.at(-1)
        return <div className="paper-row" key={a.id}>
          <div className="paper-icon"><FileCheck2 size={19} /></div><div className="paper-description"><strong>{a.snapshot.exam.title}</strong>
            <div className="meta">{a.snapshot.subject.name} / {a.snapshot.section.name} · {formatDate(a.submittedAt ?? a.updatedAt)}</div>
            {a.snapshot.exam.demo && <Badge tone="teal">示例题</Badge>}</div>
          <Badge tone={last ? 'teal' : ''}>{last ? `${sum(last.results.map(r => r.score))}/${maxScore(a.snapshot)} 分` : a.submittedAt ? '待批改' : '作答中'}</Badge>
          <button className="btn small" onClick={() => go((a.submittedAt ? 'results/' : 'attempt/') + a.id)}>{a.submittedAt ? '查看成绩' : '继续作答'}<ChevronRight size={15} /></button>
        </div>
      })}</div>
    </section>
  </>
}

function AttemptResults({ attempt, initial }: { attempt: Attempt; initial: string }) {
  const { state, apply, go, toast } = useApp()
  const grades = state.grades.filter(g => g.attemptId === attempt.id)
  const [selected, setSelected] = useState('')
  const grade = grades.find(g => g.gradingId === selected) ?? grades.at(-1)
  const [tab, setTab] = useState(initial === 'manual' ? 'results' : initial || (grade ? 'results' : 'import'))
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<ReturnType<typeof checkGrade>>()
  const [manual, setManual] = useState(initial === 'manual')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (grade && !initial && !manual && !value && !selected) setTab('results')
  },[grade?.gradingId, initial])
  function validate(e: FormEvent) {
    e.preventDefault()
    try {
      const checked = checkGrade(state, parseInput(value))
      if (checked.attempt.id !== attempt.id) throw Error('批改中的答卷 ID 与当前页面不匹配。')
      setPreview(checked); setError('')
    }
    catch (e) { setPreview(undefined); setError(formatError(e)) }
  }
  async function install(result: Grade) {
    setBusy(true)
    try {
      await apply(draft => {
        if (result.attemptId !== attempt.id) throw Error('批改中的答卷 ID 与当前页面不匹配。')
        const checked = checkGrade(draft, result)
        return { ...draft, grades: [...draft.grades, { ...checked.grade, importedAt: now() }] }
      })
      setSelected(result.gradingId); setPreview(undefined); setValue(''); setError(''); setManual(false); setTab('results')
      toast('已保存批改版本，成绩和错题本已更新。')
    } catch (e) { setError(formatError(e)) }
    finally { setBusy(false) }
  }
  return <>
    <div className="page-title"><div><button className="text-button back" onClick={() => go('results')}><ArrowLeft size={16} />全部答卷</button><h1>{attempt.snapshot.exam.title}</h1><p>{attempt.snapshot.subject.name} / {attempt.snapshot.section.name} · {formatDate(attempt.submittedAt!)} 交卷</p></div>
      <button className="btn" onClick={() => go('attempt/' + attempt.id)}>查看原答卷<ChevronRight size={16} /></button></div>
    <ReviewStatus attempt={attempt} onManual={()=>{setError('');setManual(true)}}/>
    <section className="card flow">
      <div className="tabs">
        <button className={tab === 'results' ? 'active' : ''} onClick={() => setTab('results')}><FileCheck2 size={17} />评分明细</button>
        <button className={tab === 'import' ? 'active' : ''} onClick={() => setTab('import')}><Upload size={17} />导入批改</button>
      </div>
      {tab === 'import' ? <form className="flow" onSubmit={validate}>
        <div className="toolbar wrap"><p className="muted">将 ChatGPT 返回的 GradingResult JSON 粘贴到这里。</p>
          <div className="actions wrap">
            <label className="btn file-button"><Upload size={15} />上传 JSON<input accept=".json,.txt" type="file" onChange={e => {
              const file = e.target.files?.[0]
              if (file) void file.text().then(text => { setValue(text); setPreview(undefined); setError('') }).catch(e => setError(formatError(e)))
              e.target.value = ''
            }} /></label>
            <button type="button" className="btn" onClick={() => void copy(stringify(gradeTemplate(attempt))).then(() => toast('已复制带有本答卷 ID 的评分模板。')).catch(e => setError(formatError(e)))}><Clipboard size={15} />复制本卷评分模板</button>
          </div>
        </div>
        <label className="field">批改结果 JSON<textarea className="code-input" rows={11} required aria-label="批改结果 JSON" value={value} onChange={e => { setValue(e.target.value); setPreview(undefined); setError('') }} placeholder="粘贴带有题目得分、小问得分和解析的 JSON…" /></label>
        <div className="actions"><button className="btn primary"><FileJson size={16} />校验批改结果</button></div>
        {preview && <div className="part flow"><div className="toolbar"><strong>校验通过 · {preview.total} / {preview.max} 分</strong><button className="btn primary" type="button" disabled={busy} onClick={() => void install(preview.grade)}>确认保存批改</button></div>
          <div className="table-wrap"><table><thead><tr><th>题目 ID</th><th>得分</th><th>状态</th><th>扣分原因</th></tr></thead><tbody>{preview.grade.results.map(r => {
            const q = attempt.snapshot.exam.questions.find(q => q.id === r.questionId)!
            return <tr key={r.questionId}><td>{r.questionId}</td><td>{r.score}/{q.points}</td><td>{gradeStatus(q, r.score, attempt.answers[q.id])}</td><td><Markdown text={r.deductions || '—'} /></td></tr>
          })}</tbody></table></div>
        </div>}
      </form> : grade ? <>
        <div className="score-banner"><div><small>试卷成绩</small><div className="big-score">{sum(grade.results.map(result => result.score))}<span> / {maxScore(attempt.snapshot)} 分</span></div></div>
          <div className="actions wrap">
            <label className="actions" title="批改版本"><History size={16} /><select aria-label="批改版本" value={grade.gradingId} onChange={e => setSelected(e.target.value)}>{[...grades].reverse().map((g, i) => <option value={g.gradingId} key={g.gradingId}>版本 {grades.length - i} · {g.gradedBy} · {formatDate(g.importedAt)}</option>)}</select></label>
            <button className="btn" onClick={() => { setError(''); setManual(true) }}><Pencil size={16} />调整分数</button>
            <button className="text-button" onClick={()=>go('wrongs')}>查看错题本</button>
          </div>
        </div>
        {grade.advice && <div className="part"><strong>学习建议</strong><Markdown text={grade.advice} /></div>}
        <div className="table-wrap"><table><thead><tr><th>题目</th><th>得分</th><th>批改状态</th><th>知识点</th><th /></tr></thead><tbody>
          {attempt.snapshot.exam.questions.map((q, i) => {
            const r = grade.results.find(r => r.questionId === q.id)!
            return <tr key={q.id}><td>第 {i + 1} 题 · {names[q.type]}</td><td>{r.score}/{q.points}</td><td><Badge tone={r.score === q.points ? 'teal' : 'rose'}>{gradeStatus(q, r.score, attempt.answers[q.id])}</Badge></td>
              <td>{[...new Set([...q.tags, ...r.weakTags])].join('、') || '—'}</td><td><button className="btn small" onClick={() => go(`review/${attempt.id}/${q.id}?grading=${grade.gradingId}`)}>批改与订正<ChevronRight size={14} /></button></td></tr>
          })}
        </tbody></table></div>
      </> : <Empty title="这份答卷还未批改" icon={<FileCheck2 size={23} />}><div className="actions"><button className="btn primary" onClick={() => setTab('import')}>导入批改</button><button className="btn" onClick={() => setManual(true)}>手动评分</button></div></Empty>}
      <Notice message={error} kind="error" />
    </section>
    <AnswerExport attempt={attempt} onResults/>
    {manual && <ManualGrade attempt={attempt} previous={grade} onSave={install} close={() => setManual(false)} error={error} busy={busy} />}
  </>
}

function ManualGrade({ attempt, previous, onSave, close, error, busy }: { attempt: Attempt; previous?: Grade; onSave: (grade: Grade) => void; close: () => void; error: string; busy: boolean }) {
  const [draft, setDraft] = useState<Grade>(() => ({ ...gradeSchema.parse(previous ?? gradeTemplate(attempt)), gradingId: id(), gradedBy: '手动评分' }))
  const update = (id: string, change: (r: Grade['results'][number]) => Grade['results'][number]) => setDraft(d => ({ ...d, results: d.results.map(r => r.questionId === id ? change(r) : r) }))
  return <Modal title="手动评分" close={close} wide>
    <form className="flow" onSubmit={e => { e.preventDefault(); onSave(draft) }}>
      <p className="muted">保存会创建一个新的评分版本。</p>
      {attempt.snapshot.exam.questions.map((q, i) => {
        const r = draft.results.find(result => result.questionId === q.id)!
        const answered = isAnswered(attempt.answers[q.id])
        return <div className="part flow" key={q.id}>
          <div className="toolbar"><strong>第 {i + 1} 题 · {q.points} 分</strong>{!answered && <Badge>未作答</Badge>}</div>
          {q.parts.length ? <div className="fields three">{q.parts.map(p => <label className="field" key={p.id}>小问 {p.id} / {p.points} 分
            <input type="number" min={0} max={partScoreable(attempt.answers[q.id], p.id) ? p.points : 0} step={0.01} aria-label={`第 ${i + 1} 题小问 ${p.id} 得分`}
              value={r.parts.find(x => x.id === p.id)?.score ?? 0} onChange={e => {
                const n = Number(e.target.value)
                update(q.id, current => { const parts = current.parts.map(x => x.id === p.id ? { ...x, score: n } : x); return { ...current, parts, score: sum(parts.map(x => x.score)) } })
              }} />
          </label>)}</div> : <label className="field">得分<input type="number" min={0} max={answered ? q.points : 0} step={0.01} value={r.score} onChange={e => { const score = Number(e.target.value); update(q.id, x => ({ ...x, score })) }} /></label>}
          <label className="field">扣分原因<input value={r.deductions} onChange={e => { const deductions = e.target.value; update(q.id, x => ({ ...x, deductions })) }} /></label>
        </div>
      })}
      <Notice message={error} kind="error" /><div className="actions end"><button type="button" className="btn" onClick={close}>取消</button><button className="btn primary" disabled={busy}>保存评分版本</button></div>
    </form>
  </Modal>
}

export function ReviewPage({ attempt, question: q, chosenGrade }: { attempt: Attempt; question: Question; chosenGrade?: string }) {
  const { state, apply, go, toast } = useApp()
  const allGrades = state.grades.filter(g => g.attemptId === attempt.id)
  const latest = allGrades.find(g => g.gradingId === chosenGrade) ?? allGrades.at(-1)
  const result = latest?.results.find(r => r.questionId === q.id)
  const answer = attempt.answers[q.id]
  const revisions = correctionsFor(state, attempt.id, q.id)
  const previous = revisions.at(-1)
  const [text, setText] = useState(previous?.text ?? '')
  const [reflection, setReflection] = useState(previous?.reflection ?? '')
  const [images, setImages] = useState<ImageRef[]>(previous?.images ?? [])
  const [draft, setDraftImages] = useState<Map<string, string>>(new Map())
  const [status, setStatus] = useState<Correction['state']>(previous?.state ?? '已订正')
  const [remindAt, setRemind] = useState(previous?.remindAt ?? '')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [saved, setSaved] = useState(false)
  if (!result) return <Empty title="请先批改此答卷" />
  const currentResult = result
  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setFailure('')
    try {
      await apply(draft => ({ ...draft, corrections: [...draft.corrections, { id: id(), attemptId: attempt.id, questionId: q.id,
        text, reflection, images, state: status, createdAt: now(), remindAt: remindAt || undefined }] }),
      images.flatMap(img => { const url = draft.get(img.id); return url ? [{ id: img.id, dataUrl: url }] : [] }))
      setSaved(true)
      setDraftImages(new Map())
      toast('已保存订正版本。')
    } catch (error) { setFailure(formatError(error)) }
    finally { setBusy(false) }
  }
  async function retry() {
    setBusy(true)
    try {
      const root = attempt.retryOf ?? attempt.examId
      const attemptId = id()
      const next = await apply(draft => {
        if (draft.attempts.some(a => a.retryOf === root && !a.submittedAt && a.snapshot.exam.questions.length === 1 && a.snapshot.exam.questions[0].id === q.id)) return draft
        const stamp = now()
        const snapshot = { ...attempt.snapshot, exam: { ...attempt.snapshot.exam, id: id(), title: `复练 · ${attempt.snapshot.exam.title.replace(/^复练 · /, '')}`, kind: '专项强化' as const, questions: [q] } }
        return { ...draft, attempts: [...draft.attempts, { id: attemptId, examId: snapshot.exam.id, snapshot, retryOf: root, mode: 'practice', answers: {}, startedAt: stamp, updatedAt: stamp, elapsedMs: 0 }] }
      })
      const practice = next.attempts.find(a => a.id === attemptId) ?? next.attempts.find(a => a.retryOf === root && !a.submittedAt && a.snapshot.exam.questions[0].id === q.id)
      if (practice) go('attempt/' + practice.id)
    } catch (e) { setFailure(formatError(e)) }
    finally { setBusy(false) }
  }
  return <>
    <div className="page-title"><div><button className="text-button back" onClick={() => go('wrongs')}><ArrowLeft size={16} />返回错题本</button><h1>错题订正</h1><p>{attempt.snapshot.subject.name} / {attempt.snapshot.exam.title} · 第 {attempt.snapshot.exam.questions.indexOf(q) + 1} 题</p></div>
      <div className="actions"><button className="btn" onClick={() => go('results/' + attempt.id)}>返回评分明细</button><button className="btn primary" disabled={busy} onClick={() => void retry()}><RotateCcw size={16} />重新练习</button></div></div>
    <div className="split review-layout">
      <section className="card flow">
        <div className="section-head"><h2>原题与原答案</h2><Badge tone={result.score === q.points ? 'teal' : 'rose'}>{result.score}/{q.points} 分</Badge></div>
        <QuestionBody q={q} />
        {optionsFor(q).map(o => <div className="inline-md" key={o.id}><Badge tone={answer?.selected.includes(o.id) ? 'teal' : ''}>{o.id}</Badge><Markdown text={o.text} /></div>)}
        <div className="answer-read"><strong>原始答案</strong><Markdown text={answer?.selected.length ? answer.selected.join('、') : answer?.text || (isAnswered(answer) ? '见小问或手写图片。' : '未作答。')} />
          {!!answer?.images.length && <ImageGallery images={answer.images} />}
        </div>
        {q.parts.map(p => <div className="part flow" key={p.id}><strong>小问 {p.id} · {p.points} 分</strong><Markdown text={p.prompt} />
          <Markdown text={answer?.parts[p.id]?.text || (answer?.parts[p.id]?.images.length ? '见小问图片。' : '未填写文字答案。')} />
          {!!answer?.parts[p.id]?.images.length && <ImageGallery images={answer.parts[p.id].images} />}</div>)}
      </section>
      <section className="card flow">
        <div className="section-head"><h2>批改与订正</h2><Badge tone="teal">{latest?.gradedBy}</Badge></div>
        <div className="badges">{[...new Set([...currentResult.errorTypes, ...currentResult.weakTags])].map(t => <Badge key={t} tone="amber">{t}</Badge>)}</div>
        {(currentResult.correctAnswer || q.answer) && <div><h3>正确答案</h3><Markdown text={currentResult.correctAnswer || q.answer} /></div>}
        {currentResult.explanation && <div><h3>参考解析</h3><Markdown text={currentResult.explanation} /></div>}
        {currentResult.deductions && <div><h3>扣分原因</h3><Markdown text={currentResult.deductions} /></div>}
        {q.parts.map(p => {
          const feedback = currentResult.parts.find(item => item.id === p.id)
          return <div className="part" key={p.id}><strong>小问 {p.id} · {feedback?.score ?? 0}/{p.points} 分</strong><Markdown text={feedback?.feedback || '暂无小问评语。'} />
            {p.answer && <Markdown text={'**参考答案**　' + p.answer} />}</div>
        })}
        <form className="flow correction-form" onSubmit={save}>
          <Editor label="我的订正过程" value={text} change={v => { setText(v); setSaved(false) }} />
          <ImageGallery label="订正图片" images={images} draft={draft} add={(files: NewImage[]) => {
            setDraftImages(data => new Map([...data, ...files.map(img => [img.id, img.dataUrl] as const)]))
            setImages(list => [...list, ...files.map(({ dataUrl: _dataUrl, ...ref }) => ref)]); setSaved(false)
          }} change={v => { setImages(v); setSaved(false) }} />
          <Editor label="心得与错误总结" value={reflection} change={v => { setReflection(v); setSaved(false) }} />
          <div className="fields two"><label className="field">订正状态<select aria-label="订正状态" value={status} onChange={e => { setStatus(e.target.value as Correction['state']); setSaved(false) }}>{reviewStates.map(s => <option key={s}>{s}</option>)}</select></label>
            <label className="field">下次复习日期<input type="date" value={remindAt} onChange={e => { setRemind(e.target.value); setSaved(false) }} /></label></div>
          <Notice message={failure} kind="error" />
          <div className="actions"><button className="btn primary" disabled={busy || saved}>保存订正</button>{saved && <Badge tone="teal">已保存</Badge>}</div>
        </form>
        {!!revisions.length && <details className="part"><summary>订正历史 · {revisions.length} 个版本</summary>
          {[...revisions].reverse().map(c => <div className="history-item" key={c.id}><div className="toolbar"><strong>{formatDate(c.createdAt)}</strong><Badge>{c.state}</Badge></div>
            <Markdown text={c.text} /><Markdown text={c.reflection} />{c.remindAt && <p className="meta">计划复习 {c.remindAt}</p>}{!!c.images.length && <ImageGallery images={c.images} />}</div>)}
        </details>}
      </section>
    </div>
  </>
}
