import { useState } from 'react'
import { Activity, ArrowDownToLine, ChartNoAxesCombined, CircleHelp, ClipboardList, FileText, Filter, Layers3, NotebookPen, Sparkles, Target } from 'lucide-react'
import { learningRows, matchesSearch, summarize } from './analytics'
import { useApp } from './context'
import { allFilters, difficulties, formatDate, formatError, names, reviewStates, type StatsFilter } from './model'
import { Badge, Empty, Markdown, Notice } from './ui'
import { analysisText, batchPayload, copy, download, downloadJSON, type BatchMode } from './export'
import { directAi } from './reviewProtocol'
import { AiSetup } from './settings'
import { summarizeLearningWithAi, useAiConfig } from './ai'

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
    <div className="metric-value">{value}<span>{unit}</span></div><small className="metric-note">{hint}</small>
  </article>)}</div>
}

export function ScoreTrend({ data, examOnly = false }: { data: Data; examOnly?: boolean }) {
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

function Summary({data,scope}:{data:Data;scope:string}) {
  const ai=useAiConfig()
  const [busy,setBusy]=useState(false)
  const [summary,setSummary]=useState('')
  const [error,setError]=useState('')
  async function generate() {
    if (busy || !ai.hasKey || !data.attempted) return
    setBusy(true)
    setError('')
    try { setSummary(await summarizeLearningWithAi(data, scope + '。趋势和用时按匹配答卷整卷统计。')) }
    catch (e) { setError(formatError(e)) }
    finally { setBusy(false) }
  }
  return <>
    <div className="toolbar wrap ai-scope">
      <p className="meta">{data.attempted ? `${scope} · 向 ${ai.config.llmModel} 发送汇总数据、最多 10 类错因、15 个知识点和最近 10 次整卷成绩（含卷名），不含原答案或图片。` : '当前范围没有已作答的题目，调整筛选后可生成总结。'}</p>
      <div className="actions wrap"><AiSetup />
        <button className="btn primary" disabled={!ai.hasKey || !data.attempted || busy} onClick={()=>void generate()}><Sparkles size={16}/>{busy?'生成总结中…':'AI 阶段学习总结'}</button>
      </div>
    </div>
    <Notice kind="error" message={error} />
    {summary && <section className="card flow" aria-label="AI 阶段学习总结">
      <div className="section-head"><h2>AI 阶段学习总结</h2><button className="text-button" onClick={()=>setSummary('')}>收起</button></div>
      <Markdown text={summary} />
    </section>}
  </>
}

export function AnalysisPage({filter,setFilter}:{filter:StatsFilter;setFilter:(value:StatsFilter)=>void}) {
  const { state, go } = useApp()
  const [expanded, setExpanded] = useState(false)
  const advanced = [filter.chapterId,filter.sectionId,filter.type,filter.tag,filter.difficulty,filter.error,filter.status].filter(Boolean).length
  const [examOnly, setExamOnly] = useState(false)
  const ai = useAiConfig()
  const rows = learningRows(state, filter)
  const data = summarize(rows, state)
  const snapshot = rows[0]?.attempt.snapshot
  const scope = [
    filter.subjectId ? snapshot?.subject.name : '全部科目',
    filter.chapterId && snapshot?.chapter.name, filter.sectionId && snapshot?.section.name,
    filter.days ? '最近 ' + filter.days + ' 天' : '全部时间',
    filter.type && names[filter.type as keyof typeof names], filter.tag, filter.difficulty, filter.error, filter.status,
  ].filter(Boolean).join(' · ')
  const minutes = Math.round(data.timeMs / 60000)
  return <>
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　INSIGHTS</span><h1>学习数据分析</h1><p>题数按筛选结果统计，趋势与用时按匹配的整卷统计。</p></div>
      <div className="actions wrap">
        <button className="btn" onClick={() => go('batch?mode=stats')}><ArrowDownToLine size={16} />导出分析数据</button>
      </div></div>
    <section className="card slim analysis-filter" aria-label="学习数据筛选">
      <div id="analysis-fields"><FilterBar value={filter} change={setFilter} detail /></div>
      <button type="button" className="text-button analysis-more" aria-controls="analysis-fields" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        <Filter size={16}/>{expanded?'收起筛选':'更多筛选'}{advanced?' · 已选 '+advanced+' 项':''}
      </button>
      {Object.values(filter).some(Boolean) && <div className="toolbar wrap">
        <span className="meta">{rows.length ? scope : '当前筛选没有匹配记录'}</span>
        <button className="text-button" onClick={()=>setFilter(allFilters)}>重置筛选</button>
      </div>}
    </section>
    <Metrics data={data} />
    {directAi && <Summary key={JSON.stringify([filter, data, ai.config.llmModel])} data={data} scope={scope} />}
    <div className="split dashboard-layout">
      <div className="flow"><label className="check-line"><input type="checkbox" checked={examOnly} onChange={e => setExamOnly(e.target.checked)} />仅趋势图对比考试模式</label><ScoreTrend data={data} examOnly={examOnly} /></div>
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


export function BatchPage({ initialMode, initialFilter, initialSearch }: { initialMode: string | null; initialFilter:StatsFilter; initialSearch:string }) {
  const { state, toast } = useApp()
  const [filter, setFilter] = useState(initialFilter)
  const [search, setSearch] = useState(initialSearch)
  const [mode, setMode] = useState<BatchMode>(initialMode === 'wrong' || initialMode === 'stats' ? initialMode : 'full')
  const [weakOnly, setWeakOnly] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const rows = learningRows(state, filter).filter(row => (mode !== 'wrong' || row.wrong) && matchesSearch(row, search))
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
    <div className="page-title"><div><span className="section-index">STUDYLOOP　/　EXPORT</span><h1>批量导出中心</h1><p>选择多科目学习记录，生成可直接交给 AI 分析的数据。</p></div></div>
    <section className="card flow"><h2>导出模式</h2>
      <div className="mode-options three">{([
        ['full', '完整模式', '题目、作答、图片、批改与订正历史'],
        ['wrong', '错题模式', '未满分题目与相关记录'],
        ['stats', '统计模式', '成绩、知识点、错误分布与答题时间'],
      ] as const).map(([value, title, desc]) => <label className={mode === value ? 'on' : ''} key={value}>
        <input type="radio" name="batch-mode" checked={mode === value} onChange={() => setMode(value)} /><strong>{title}</strong><small>{desc}</small></label>)}</div>
      <FilterBar value={filter} change={setFilter} detail />
      {initialSearch && <label className="field">从错题本带入的关键词<input type="search" value={search} onChange={e=>setSearch(e.target.value)} /></label>}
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
