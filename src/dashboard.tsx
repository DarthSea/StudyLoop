import { useState } from 'react'
import { Activity, ArrowDownToLine, BookOpen, CalendarDays, ChartNoAxesCombined, Coffee, ChevronRight, CircleHelp, ClipboardList, Clock3, FileText, Filter, Layers3, Play, NotebookPen, Target, Upload } from 'lucide-react'
import { learningRows, summarize } from './analytics'
import { useApp } from './context'
import { allFilters, archivedPaper, correctionsFor, difficulties, formatDate, formatError, isAnswered, names, reviewStates, type Attempt, type StatsFilter } from './model'
import { Badge, Empty, Notice } from './ui'
import { analysisText, batchPayload, copy, download, downloadJSON, type BatchMode } from './export'

export function FilterBar({ value, change, detail = false }: { value: StatsFilter; change: (filter: StatsFilter) => void; detail?: boolean }) {
  const { state } = useApp()
  const subjects = new Map(state.subjects.map(s => [s.id, s.name]))
  const chapters = new Map(state.chapters.map(c => [c.id, { ...c }]))
  const sections = new Map(state.sections.map(s => [s.id, { ...s }]))
  for (const a of state.attempts) {
    subjects.set(a.snapshot.subject.id, a.snapshot.subject.name)
    chapters.set(a.snapshot.chapter.id, { ...a.snapshot.chapter, subjectId: a.snapshot.subject.id })
    sections.set(a.snapshot.section.id, { ...a.snapshot.section, chapterId: a.snapshot.chapter.id })
  }
  const tags = [...new Set([...state.papers.flatMap(p => p.questions.flatMap(q => q.tags)), ...state.attempts.flatMap(a => a.snapshot.exam.questions.flatMap(q => q.tags)), ...state.grades.flatMap(g => g.results.flatMap(r => r.weakTags))])].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  const errorTypes = [...new Set(state.grades.flatMap(g => g.results.flatMap(r => r.errorTypes)))]
  return <div className="filters">
    <select aria-label="筛选科目" value={value.subjectId} onChange={e => change({ ...value, subjectId: e.target.value, chapterId: '', sectionId: '' })}>
      <option value="">全部科目</option>{[...subjects].map(([id, name]) => <option value={id} key={id}>{name}</option>)}
    </select>
    <select aria-label="筛选时间范围" value={value.days} onChange={e => change({ ...value, days: e.target.value })}><option value="">全部时间</option><option value="7">最近 7 天</option><option value="30">最近 30 天</option><option value="90">最近 90 天</option><option value="365">最近一年</option></select>
    {detail && <>
      <select aria-label="筛选章节" value={value.chapterId} onChange={e => change({ ...value, chapterId: e.target.value, sectionId: '' })}>
        <option value="">全部章节</option>{[...chapters.values()].filter(c => !value.subjectId || c.subjectId === value.subjectId).map(c => <option value={c.id} key={c.id}>{c.name}</option>)}
      </select>
      <select aria-label="筛选小节" value={value.sectionId} onChange={e => change({ ...value, sectionId: e.target.value })}>
        <option value="">全部小节</option>{[...sections.values()].filter(s => (!value.chapterId || s.chapterId === value.chapterId) && (!value.subjectId || chapters.get(s.chapterId)?.subjectId === value.subjectId)).map(s => <option value={s.id} key={s.id}>{s.name}</option>)}
      </select>
      <select aria-label="筛选题型" value={value.type} onChange={e => change({ ...value, type: e.target.value })}><option value="">全部题型</option>{Object.entries(names).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
      <select aria-label="筛选知识点" value={value.tag} onChange={e => change({ ...value, tag: e.target.value })}><option value="">全部知识点</option>{tags.map(t => <option key={t}>{t}</option>)}</select>
      <select aria-label="筛选难度" value={value.difficulty} onChange={e => change({ ...value, difficulty: e.target.value })}><option value="">全部难度</option>{difficulties.map(t => <option key={t}>{t}</option>)}</select>
      <select aria-label="筛选错误类型" value={value.error} onChange={e => change({ ...value, error: e.target.value })}><option value="">全部错误类型</option>{errorTypes.map(t => <option key={t}>{t}</option>)}</select>
      <select aria-label="筛选订正状态" value={value.status} onChange={e => change({ ...value, status: e.target.value })}><option value="">全部订正状态</option><option>未掌握</option>{reviewStates.map(t => <option key={t}>{t}</option>)}</select>
    </>}
  </div>
}

type Data = ReturnType<typeof summarize>
function Metrics({ data }: { data: Data }) {
  const statistics = [
    { label: '累计作答', icon: ClipboardList, value: data.attempted, unit: '题', hint: '已填写或上传答案' },
    { label: '答题正确率', icon: Target, value: data.graded ? Math.round(data.correct / data.graded * 100) : '—', unit: data.graded ? '%' : '', hint: `${data.graded} 道已批改` },
    { label: '错题收录', icon: NotebookPen, value: data.wrong, unit: '题', hint: `${data.repaired} 道已订正` },
    { label: '待巩固知识点', icon: Layers3, value: data.topics.filter(t => t.status === '需巩固' || t.status === '优先复习').length, unit: '项', hint: '依据最近的批改记录' },
  ]
  return <div className="metric-grid">{statistics.map(({ label, icon: Icon, value, unit, hint }) => <article className="metric" key={label} title={hint}>
    <div className="metric-label"><Icon size={17} />{label}</div>
    <div className="metric-value">{value}<span>{unit}</span></div>
  </article>)}</div>
}

function Trend({ data, examOnly = false }: { data: Data; examOnly?: boolean }) {
  const values = data.trend.filter(t => !examOnly || t.mode === 'exam').slice(-12)
  return <section className="card trend-card">
    <div className="section-head"><div><h2>{examOnly ? '考试成绩趋势' : '成绩趋势'}</h2><p className="meta">最近 12 次已批改答卷</p></div><Activity size={19} className="muted" /></div>
    {!values.length ? <div className="trend-empty"><Empty icon={<ChartNoAxesCombined size={21} />} title="暂无成绩记录" text="交卷并导入批改后，图表会在这里更新。" /></div> :
      <div className="chart-values" aria-label="历史成绩百分比">
        {values.map((value, i) => {
          const percentage = Math.round(value.score / value.max * 100)
          return <div key={value.id} title={`${value.title} · ${value.score}/${value.max} 分`}><strong>{percentage}%</strong><div className="bar-track"><i style={{ height: percentage + '%' }} /></div><small>{i + 1}</small></div>
        })}
      </div>}
    {!!values.length && <div className="table-wrap"><table className="compact-table"><thead><tr><th>记录</th><th>试卷</th><th>日期</th><th>成绩</th></tr></thead><tbody>{values.map((r, i) => <tr key={r.id}><td>{i + 1}</td><td>{r.title} {r.demo && <Badge>示例题</Badge>}</td><td>{formatDate(r.date)}</td><td>{r.score}/{r.max}</td></tr>)}</tbody></table></div>}
  </section>
}

function localDay(date: Date) {
  const local = new Date(date)
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset())
  return local.toISOString().slice(0, 10)
}

function WeekStrip({ date, attempts }: { date: Date; attempts: Attempt[] }) {
  const monday = date.getDate() - (date.getDay() + 6) % 7
  const submitted = new Set(attempts.flatMap(a => a.submittedAt ? [localDay(new Date(a.submittedAt))] : []))
  return <div className="week-strip" aria-label="本周交卷记录">
    {Array.from('一二三四五六日', (label, index) => {
      const day = new Date(date)
      day.setDate(monday + index)
      const key = localDay(day)
      const done = submitted.has(key)
      return <time key={key} dateTime={key} aria-current={key === localDay(date) ? 'date' : undefined}
        className={done ? 'has-submission' : ''} title={key + (done ? ' 已交卷' : ' 无交卷记录')}>
        <small>{label}</small><span>{day.getDate()}</span>
      </time>
    })}
  </div>
}

function ReviewQueue({ filter, date, drafts }: { filter: StatsFilter; date: Date; drafts: Attempt[] }) {
  const { state, go } = useApp()
  const today = localDay(date)
  const reminders = state.corrections.filter(c => c.remindAt && c.remindAt <= today && c.state !== '已掌握' &&
    correctionsFor(state, c.attemptId, c.questionId).at(-1)?.id === c.id).flatMap(c => {
      const attempt = state.attempts.find(a => a.id === c.attemptId)
      if (!attempt || filter.subjectId && attempt.snapshot.subject.id !== filter.subjectId) return []
      return [{ ...c, name: attempt.snapshot.exam.title, q: attempt.snapshot.exam.questions.find(q => q.id === c.questionId)?.tags.join('、') }]
    })
  return <section className="card review-queue">
    <div className="section-head"><h2>待办与复习</h2><CalendarDays size={19} className="muted" /></div>
    <WeekStrip date={date} attempts={state.attempts.filter(a => !filter.subjectId || a.snapshot.subject.id === filter.subjectId)} />
    {!reminders.length && !drafts.length && <Empty icon={<Coffee size={26} strokeWidth={1.6} />} title="今天没有待办" />}
    {drafts.slice(0, 4).map(d => <button className="queue-item" key={d.id} onClick={() => go('attempt/' + d.id)}><FileText size={17} /><span><strong>{d.snapshot.exam.title}</strong><small>继续作答</small></span></button>)}
    {reminders.slice(0, 4).map(c => <button className="queue-item" key={c.id} onClick={() => go(`review/${c.attemptId}/${c.questionId}`)}><Clock3 size={17} /><span><strong>{c.q || c.name}</strong><small>复习日期 {c.remindAt}</small></span></button>)}
    <button className="text-button" onClick={() => go(drafts.length ? 'results' : 'wrongs')}>{drafts.length ? '查看答卷记录' : '打开错题本'}</button>
  </section>
}

function greeting(hour: number) {
  if (hour < 5) return '夜深了，早点休息'
  if (hour < 11) return '早上好，欢迎回来'
  if (hour < 14) return '中午好，欢迎回来'
  if (hour < 18) return '下午好，欢迎回来'
  return '晚上好，欢迎回来'
}

export function Dashboard({ today }: { today: Date }) {
  const { state, go } = useApp()
  const [filter, setFilter] = useState(allFilters)
  const rows = learningRows(state, filter)
  const data = summarize(rows, state)
  const activePapers = state.papers.filter(p => !archivedPaper(state, p) && (!filter.subjectId || p.subjectId === filter.subjectId))
    .sort((a, b) => Number(a.demo) - Number(b.demo) || b.updatedAt.localeCompare(a.updatedAt))
  const drafts = state.attempts.filter(a => !a.submittedAt && (!filter.subjectId || a.snapshot.subject.id === filter.subjectId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const latest = drafts[0]
  const library = filter.subjectId ? 'library/' + filter.subjectId : 'library'
  const answered = latest?.snapshot.exam.questions.filter(q => isAnswered(latest.answers[q.id])).length
  const realRecords = [...new Map(rows.map(row => [row.attempt.id, row.attempt])).values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return <>
    <section className="welcome">
      <div className="welcome-copy">
        <h2>{greeting(today.getHours())}</h2>
        {latest ? <p title={latest.snapshot.exam.title}>已答 {answered}/{latest.snapshot.exam.questions.length} 题 · {latest.snapshot.exam.title}</p>
          : <p>{activePapers.length ? '选一份试卷，开始今天的练习。' : '导入一份试卷，开始今天的练习吧。'}</p>}
        <div className="actions">
          {latest ? <button className="btn hero-primary" onClick={() => go('attempt/' + latest.id)}><Play size={17} />继续作答</button>
            : <button className="btn hero-primary" onClick={() => go(library)}><BookOpen size={18} />打开题库</button>}
          <button className="btn hero-secondary" onClick={() => go('import')}><Upload size={17} />导入试卷</button>
        </div>
      </div>
    </section>
    <section className="overview">
      <div className="section-head wrap"><h2>学习概览</h2><FilterBar value={filter} change={setFilter} /></div>
      <Metrics data={data} />
    </section>
    <div className="split dashboard-layout">
      <section className="card paper-shelf">
        <div className="section-head"><h2>最近试卷</h2><button className="text-button" onClick={() => go(library)}>全部试卷</button></div>
        {!activePapers.length && <Empty icon={<BookOpen size={20} />} title="当前科目没有试卷" />}
        {activePapers.slice(0, 4).map(p => {
          const draft = drafts.find(a => a.examId === p.id && !a.retryOf)
          return <button className="queue-item" key={p.id} onClick={() => go(draft ? 'attempt/' + draft.id : 'library/' + p.subjectId + '?paper=' + p.id)}>
            <span className="paper-icon"><FileText size={20} /></span>
            <span><strong>{p.title}</strong><small>{state.sections.find(s => s.id === p.sectionId)?.name} · {p.questions.length} 题{p.demo && ' · 示例题'}</small></span>
            <span className="paper-action">{draft ? '继续作答' : '开始练习'}</span>
          </button>
        })}
      </section>
      <ReviewQueue filter={filter} date={today} drafts={drafts} />
    </div>
    <div className="split dashboard-layout">
      <Trend data={data} />
      <section className="card"><div className="section-head"><h2>最近学习记录</h2><button className="text-button" onClick={() => go('results')}>全部</button></div>
        {!realRecords.length && <Empty icon={<Activity size={20} />} title="暂无学习记录" text="开始练习后，可在这里查看进度。" />}
        {realRecords.slice(0, 5).map(a => <button className="queue-item" key={a.id} onClick={() => go((a.submittedAt ? 'results/' : 'attempt/') + a.id)}><FileText size={17} /><span><strong>{a.snapshot.exam.title}</strong><small>{formatDate(a.updatedAt)} · {a.submittedAt ? '已交卷' : '作答中'}</small></span></button>)}
      </section>
    </div>
  </>
}

export function AnalysisPage() {
  const { state, go } = useApp()
  const [filter, setFilter] = useState(allFilters)
  const [examOnly, setExamOnly] = useState(false)
  const data = summarize(learningRows(state, filter), state)
  const minutes = Math.round(data.timeMs / 60000)
  return <>
    <div className="page-title"><div><h1>学习数据分析</h1></div><button className="btn" onClick={() => go('batch')}><ArrowDownToLine size={16} />导出分析数据</button></div>
    <section className="card slim"><FilterBar value={filter} change={setFilter} detail /></section>
    <Metrics data={data} />
    <div className="split dashboard-layout">
      <div className="flow"><label className="check-line"><input type="checkbox" checked={examOnly} onChange={e => setExamOnly(e.target.checked)} />只对比考试模式</label><Trend data={data} examOnly={examOnly} /></div>
      <section className="card flow"><div className="section-head"><h2>错误分布</h2><Filter size={17} className="muted" /></div>
        <div className="badges"><Badge>答题用时 {minutes} 分钟</Badge><Badge>订正率 {data.wrong ? Math.round(data.repaired / data.wrong * 100) + '%' : '—'}</Badge></div>
        {!data.errorTypes.length ? <Empty icon={<CircleHelp size={20} />} title="暂无错误类型记录" /> : data.errorTypes.map(e => <div className="flow tight" key={e.name}><div className="toolbar"><span>{e.name}</span><strong>{e.count}</strong></div><progress aria-label={e.name} value={e.count} max={data.errorTypes[0].count} /></div>)}
      </section>
    </div>
    <section className="card flow"><div className="section-head"><div><h2>知识点掌握</h2><p className="meta">掌握度 = 最近 3 条已批改题目的平均得分比例。同题复练单独计入，样本少于 2 条时暂不判断。</p></div></div>
      {!data.topics.length ? <Empty icon={<Layers3 size={20} />} title="暂无已评分知识点" /> :
        <div className="table-wrap"><table><thead><tr><th>知识点</th><th>科目</th><th>批改样本 / 复练</th><th>最近得分比例</th><th>掌握度</th><th>状态</th></tr></thead><tbody>{data.topics.map(t => <tr key={t.subject + t.topic}><td>{t.topic}</td><td>{t.subject}</td><td>{t.attempts} / {t.repeats}</td><td>{t.recent.map(n => n + '%').join('、')}</td><td>{t.mastery}%</td><td><Badge tone={t.status === '已掌握' ? 'teal' : 'amber'}>{t.status}</Badge></td></tr>)}</tbody></table></div>}
    </section>
    <div className="split even"><section className="card flow"><h2>科目汇总</h2>{!data.subjects.length ? <Empty title="暂无科目作答记录" /> : <div className="table-wrap"><table><thead><tr><th>科目</th><th>作答数</th><th>正确率</th></tr></thead><tbody>{data.subjects.map(s => <tr key={s.name}><td>{s.name}</td><td>{s.attempts}</td><td>{s.graded ? Math.round(s.correct / s.graded * 100) + '%' : '—'}</td></tr>)}</tbody></table></div>}</section>
      <section className="card flow"><h2>章节平均得分</h2>{!data.chapters.length ? <Empty title="暂无章节成绩记录" /> : <div className="table-wrap"><table><thead><tr><th>章节</th><th>样本</th><th>题均得分率</th></tr></thead><tbody>{data.chapters.map(s => <tr key={s.subject + s.name}><td>{s.name}</td><td>{s.count}</td><td>{s.average}%</td></tr>)}</tbody></table></div>}</section></div>
  </>
}

export function WrongsPage() {
  const { state, go } = useApp()
  const [filter, setFilter] = useState(allFilters)
  const rows = learningRows(state, filter).filter(row => row.wrong).reverse()
  return <>
    <div className="page-title"><div><h1>错题本</h1><p>订正错题，安排复习。</p></div><button className="btn" onClick={() => go('batch?mode=wrong')}><ArrowDownToLine size={16} />导出错题</button></div>
    <section className="card flow"><div className="section-head"><h2>错题筛选</h2><Badge>{rows.length} 道符合条件</Badge></div><FilterBar value={filter} change={setFilter} detail />
      {!rows.length ? <Empty icon={<NotebookPen size={22} />} title="暂无符合条件的错题" text="批改后未得满分的题目会自动收录到这里。" /> :
        <div className="paper-list">{rows.map(({ attempt, q, result, status, times }) => <div className="paper-row" key={attempt.id + '/' + q.id}>
          <span className="paper-icon amber"><NotebookPen size={18} /></span><div className="paper-description"><strong>{attempt.snapshot.exam.title} · 第 {attempt.snapshot.exam.questions.indexOf(q) + 1} 题</strong>
            <div className="meta">{attempt.snapshot.subject.name} · {names[q.type]} · {q.difficulty} · {formatDate(attempt.submittedAt!)}</div>
            <div className="badges">{[...new Set([...q.tags, ...(result?.errorTypes ?? [])])].map(t => <Badge key={t}>{t}</Badge>)}{times > 1 && <Badge tone="rose">失分 {times} 次</Badge>}</div>
          </div><Badge tone={status === '已掌握' || status === '已订正' ? 'teal' : 'amber'}>{status}</Badge><strong>{result?.score}/{q.points}</strong>
          <button className="btn small" onClick={() => go(`review/${attempt.id}/${q.id}`)}>查看订正</button>
        </div>)}</div>}
    </section>
  </>
}

export function BatchPage({ initialMode }: { initialMode: string | null }) {
  const { state, toast } = useApp()
  const [filter, setFilter] = useState(allFilters)
  const [mode, setMode] = useState<BatchMode>(initialMode === 'wrong' ? 'wrong' : 'full')
  const [weakOnly, setWeakOnly] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const rows = learningRows(state, filter).filter(row => mode !== 'wrong' || row.wrong)
  const papers = [...new Map(rows.map(row => [row.attempt.examId, row.attempt.snapshot])).values()]
  const visible = papers.filter(p => selected.includes(p.exam.id)).map(p => p.exam.id)
  const selectedRows = rows.filter(r => visible.includes(r.attempt.examId))
  const groups = [...new Set(papers.map(p => p.subject.id))]
  function toggle(papers: string[]) {
    setSelected(list => papers.every(p => list.includes(p)) ? list.filter(x => !papers.includes(x)) : [...new Set([...list, ...papers])])
  }
  async function run(format: 'json' | 'md' | 'copy') {
    setBusy(true); setFailure('')
    try {
      const payload = await batchPayload(state, rows, mode, visible, weakOnly)
      if (format === 'json') downloadJSON('StudyLoop-学习记录.json', payload)
      else if (format === 'md') download('StudyLoop-学习分析.md', analysisText(payload), 'text/markdown;charset=utf-8')
      else await copy(analysisText(payload))
      toast(format === 'copy' ? '已复制分析数据和提示词。' : '已导出学习记录。')
    } catch (e) { setFailure(formatError(e)) }
    finally { setBusy(false) }
  }
  return <>
    <div className="page-title"><div><h1>批量导出中心</h1><p>选择多科目学习记录，生成可直接交给 AI 分析的数据。</p></div></div>
    <section className="card flow"><h2>导出模式</h2>
      <div className="mode-options three">{([
        ['full', '完整模式', '题目、作答、图片、批改与订正历史'],
        ['wrong', '错题模式', '未满分题目与相关记录'],
        ['stats', '统计模式', '成绩、知识点、错误分布与答题时间'],
      ] as const).map(([value, title, desc]) => <label className={mode === value ? 'on' : ''} key={value}>
        <input type="radio" name="batch-mode" checked={mode === value} onChange={() => setMode(value)} /><strong>{title}</strong><small>{desc}</small></label>)}</div>
      <FilterBar value={filter} change={setFilter} detail />
      {mode === 'stats' && <label className="check-line"><input type="checkbox" checked={weakOnly} onChange={e => setWeakOnly(e.target.checked)} />掌握情况仅保留需巩固和优先复习的知识点</label>}
    </section>
    <section className="card flow">
      <div className="section-head"><div><h2>选择导出范围</h2><p className="meta">已选 {visible.length} 份试卷 · {selectedRows.length} 道题目记录</p></div><button className="btn small" disabled={!papers.length} onClick={() => toggle(papers.map(p => p.exam.id))}>{visible.length === papers.length && papers.length ? '取消全选' : '全选当前结果'}</button></div>
      {!papers.length && <Empty icon={<FileText size={21} />} title="没有可导出的记录" text="完成答题，或调整筛选条件后再试。" />}
      {groups.map(subject => {
        const subjectPapers = papers.filter(p => p.subject.id === subject)
        return <div className="batch-group" key={subject}><label className="check-line"><input type="checkbox" checked={subjectPapers.every(p => visible.includes(p.exam.id))} onChange={() => toggle(subjectPapers.map(p => p.exam.id))} /><strong>{subjectPapers[0].subject.name}</strong></label>
          {[...new Set(subjectPapers.map(p => p.chapter.id))].map(chapterId => {
            const items = subjectPapers.filter(p => p.chapter.id === chapterId)
            return <div className="tree-indent" key={chapterId}><label className="check-line"><input type="checkbox" checked={items.every(p => visible.includes(p.exam.id))} onChange={() => toggle(items.map(p => p.exam.id))} />{items[0].chapter.name}</label>
              <div className="tree-indent">{items.map(p => <label className="check-line" key={p.exam.id}><input type="checkbox" checked={visible.includes(p.exam.id)} onChange={() => toggle([p.exam.id])} />{p.exam.title}</label>)}</div>
            </div>
          })}</div>
      })}
      <Notice message={failure} kind="error" />
      <div className="actions wrap"><button className="btn primary" disabled={!visible.length || busy} onClick={() => void run('json')}><ArrowDownToLine size={16} />下载 JSON</button>
        <button className="btn" disabled={!visible.length || busy} onClick={() => void run('md')}><ArrowDownToLine size={16} />下载 Markdown</button>
        <button className="btn" disabled={!visible.length || busy} onClick={() => void run('copy')}>复制分析数据与提示词</button></div>
    </section>
  </>
}
