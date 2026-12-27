import type { QuestionSet } from './model'

export const questionExample = {
  type: 'QuestionSet', schemaVersion: 1,
  subject: { id: 'discrete-math', name: '离散数学' },
  chapter: { id: 'counting-8', name: '第8章 高级计数技术' },
  section: { id: 'counting-83', name: '8.3 分治算法与递推关系' },
  exam: {
    id: 'sample-83-01', title: '递推关系 · 小节测验', kind: '小节测验', minutes: 25, demo: true,
    questions: [{
      id: 'q1', type: 'single', points: 5, difficulty: '基础', tags: ['递推关系'],
      source: '格式示例', prompt: '设 $a_0=1$，$a_n=2a_{n-1}$（$n\\ge1$），求 $a_3$。',
      options: [{ id: 'A', text: '$6$' }, { id: 'B', text: '$8$' }],
      answer: 'B', rubric: '选 B 得 5 分。',
    }, {
      id: 'q2', type: 'composite', points: 10, difficulty: '中等', tags: ['递推关系', '归纳法'],
      source: '格式示例', prompt: '设 $b_0=0$，当 $n\\ge1$ 时 $b_n=b_{n-1}+2n$。',
      parts: [{ id: 'a', prompt: '求 $b_3$。', points: 3 }, { id: 'b', prompt: '用归纳法证明 $b_n=n(n+1)$。', points: 7 }],
    }],
  },
}

export const gradingExample = {
  type: 'GradingResult', schemaVersion: 1, subjectId: 'discrete-math',
  examId: 'sample-83-01', attemptId: 'actual-attempt-id', gradingId: 'grading-01',
  gradedBy: 'ChatGPT', advice: '优先练习归纳步。',
  results: [
    { questionId: 'q1', score: 5, parts: [], correctAnswer: 'B', explanation: '$a_3=2^3=8$。', deductions: '', errorTypes: [], weakTags: [] },
    { questionId: 'q2', score: 5, parts: [{ id: 'a', score: 3, feedback: '$b_3=12$。' }, { id: 'b', score: 2, feedback: '写出了基础情形。' }],
      correctAnswer: '$b_3=12$；$b_n=n(n+1)$。', explanation: '归纳步：$b_{n+1}=b_n+2(n+1)=(n+1)(n+2)$。', deductions: '缺少归纳步，扣 5 分。', errorTypes: ['证明不严谨'], weakTags: ['归纳法'] },
  ],
}

export const submissionExample = {
  type: 'AnswerSubmission', schemaVersion: 1, subjectId: 'discrete-math', examId: 'sample-83-01',
  attemptId: 'actual-attempt-id', set: questionExample, mode: 'practice', maxScore: 15,
  elapsedMs: 5000, startedAt: '2026-01-01T00:00:00.000Z', submittedAt: '2026-01-01T00:00:05.000Z',
  exportedAt: '2026-01-01T00:00:05.000Z',
  answers: [{ questionId: 'q1', unanswered: false, selected: ['B'], text: '', images: [], parts: [] }, { questionId: 'q2', unanswered: true, selected: [], text: '', images: [], parts: [{ id: 'a', text: '', images: [] }, { id: 'b', text: '', images: [] }] }],
  gradingPrompt: '按下面的批改提示词评分。',
}

export const gradingPrompt = `请批改以下 StudyLoop AnswerSubmission。使用答卷中的科目、试卷、答卷、题目和小问 ID，按题目分值严格评分。计算题检查过程和结果，证明题检查定义、前提、推理与结论。参考答案、评分标准为空时独立解题。整题未作答时给 0 分。综合题逐小问给分，整题得分等于小问之和。逐题给出正确答案、完整解析、具体扣分原因、错误类型、薄弱标签，并给出复习建议。若作答仅在手写图里，读取随答卷提供的实际图片；看不清或缺图时请先说明并请求补图。返回一个合法 GradingResult JSON 对象，不加额外文字。gradingId 使用新 ID。JSON 字符串中的 LaTeX 反斜杠要转义。\n\n格式示例（替换示例 ID、题目和得分，结果须覆盖全部题目）：\n${JSON.stringify(gradingExample, null, 2)}`

export const questionPrompt = `请为我生成符合 StudyLoop QuestionSet v1 的试卷。按我指定的科目、章节、小节、题量和难度出题，复用已有的科目/章节/小节 ID，为试卷及其题目分配唯一 ID。每道题须独立提供解题所需的表格、代码、定义、图形和背景。用 Markdown 编写题干，数学公式用 $...$ 或单独成行的 $$...$$，JSON 中数学反斜杠需双写。单选和多选的选项使用 A–Z；判断题可省略选项；支持 single、multiple、trueFalse、blank、short、calculation、proof、programming、composite。综合题逐小问标分，小问总分等于整题。题目图片放 media，包含 alt 和 dataUrl；也可用 graph 的 nodes（id、label、x、y，坐标 0–100）和 edges（from、to，可带 label、directed）。参考答案与评分标准可选，各自放 answer 和 rubric。可选 hints 数组严格包含三条依序递进的提示：关键条件、解题方法、中间步骤；不得泄露答案、正确选项、完整证明或其他小问答案。综合题请给每个小问独立的 hints；每条最多500字。仅输出 JSON 对象，多卷则输出对象数组。请把 demo 改为 false。\n\n示例：\n${JSON.stringify(questionExample, null, 2)}`

export const analysisPrompt = '请分析这批 StudyLoop 学习记录。按科目和知识点找出重复错误，区分概念、公式、计算、审题和证明不严谨，结合样本量、得分和复练次数说明掌握程度。给出有优先顺序的复习计划，并按 QuestionSet v1 生成自包含的强化训练，难度匹配历史表现。统计不足的主题请指出样本量。'
export const retryPrompt = '请根据我的 StudyLoop 错题生成专项强化试卷。围绕重复出错的知识点逐步加难，每题提供完整的定义、图表、代码或背景。以 StudyLoop QuestionSet v1 JSON 输出，分值和评分标准分开，题目 ID 使用新值。'
export const summaryPrompt = '请按 StudyLoop 学习记录写阶段总结。报告各科的成绩、变化、典型错误及薄弱点，每条判断附样本数量或相关试卷。安排下一阶段可执行的复习任务并给出检验标准。'

export const markdownExample = `# 生成函数专项
科目: 离散数学
科目ID: discrete-math
章节: 第8章 高级计数技术
章节ID: counting-8
小节: 8.4 生成函数
小节ID: counting-84
试卷ID: sample-84-md
考试类型: 专项强化

## q1 | single | 5 | 基础
标签: 生成函数
来源: 格式示例

设 $F(x)=(1+x)^3$。$[x^2]F(x)$ 等于多少？

- [A] $1$
- [B] $3$
- [C] $6$

### 参考答案
B

### 评分标准
选 B 得 5 分。

## q2 | composite | 10 | 中等
标签: 生成函数,系数提取

设 $F(x)=(1+x)^4$，回答两问。

### a | 4
写出二项式展开公式。

### b | 6
求 $[x^2]F(x)$。`

export function parseMarkdownSet(input: string) {
  const lines = input.split(/\r?\n/)
  const title = lines.shift()!.slice(2).trim()
  const meta: Record<string, string> = {}
  const questions: { id: string; type: string; points: number; difficulty: string; prompt: string; tags: string[]; source: string; options: { id: string; text: string }[]; parts: { id: string; points: number; prompt: string }[]; answer: string; rubric: string }[] = []
  let current: typeof questions[number] | undefined
  let part: typeof questions[number]['parts'][number] | undefined
  let field: 'prompt' | 'answer' | 'rubric' = 'prompt'
  let fence = ''
  for (const line of lines) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1]
      else if (fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length && !fenceMatch[2].trim()) fence = ''
    } else if (!fence) {
      const question = line.match(/^## +([^|]+)\|([^|]+)\|([^|]+)(?:\|([^|]+))?$/)
      if (question) {
        current = { id: question[1].trim(), type: question[2].trim(), points: Number(question[3].trim()), difficulty: question[4]?.trim() ?? '中等', prompt: '', tags: [], source: '', options: [], parts: [], answer: '', rubric: '' }
        questions.push(current)
        part = undefined
        field = 'prompt'
        continue
      }
      if (!current) {
        const match = line.match(/^([^:：]+)[:：]\s*(.*)$/)
        if (match) meta[match[1].trim()] = match[2].trim()
        else if (line.trim()) throw new Error('Markdown 试卷标题后应提供科目、章节、小节、试卷 ID 等元信息。')
        continue
      }
      const heading = line.match(/^###\s+(参考答案|评分标准)\s*$/)
      if (heading) {
        field = heading[1] === '参考答案' ? 'answer' : 'rubric'
        part = undefined
        continue
      }
      const subpart = line.match(/^###\s+([^|]+)\|([^|]+)$/)
      if (subpart) {
        part = { id: subpart[1].trim(), points: Number(subpart[2].trim()), prompt: '' }
        current.parts.push(part)
        field = 'prompt'
        continue
      }
      if (!part && field === 'prompt') {
        const option = line.match(/^-\s+\[([A-Z])\]\s+(.+)$/)
        if (option) { current.options.push({ id: option[1], text: option[2] }); continue }
        const property = line.match(/^(标签|来源)[:：]\s*(.*)$/)
        if (property) {
          if (property[1] === '标签') current.tags = property[2].split(/[,，、]/).map(s => s.trim()).filter(Boolean)
          else current.source = property[2]
          continue
        }
      }
    }
    if (!current) throw new Error('Markdown 代码块请写在具体题目内。')
    if (part) part.prompt += line + '\n'
    else current[field] += line + '\n'
  }
  return {
    type: 'QuestionSet', schemaVersion: 1,
    subject: { id: meta['科目ID'], name: meta['科目'] }, chapter: { id: meta['章节ID'], name: meta['章节'] }, section: { id: meta['小节ID'], name: meta['小节'] },
    exam: { id: meta['试卷ID'], title, kind: meta['考试类型'], minutes: meta['考试分钟'] ? Number(meta['考试分钟']) : undefined, questions },
  }
}

export const protocols = [
  { title: 'QuestionSet', purpose: '题目与试卷导入', example: questionExample, fields: '必填 type、schemaVersion、subject、chapter、section、exam。层级为 {id,name}。exam 必填 id、title、questions，各题必填 id、type、prompt、points。单选及多选须有 options，综合题须有 parts，且小问分值之和等于题目分值。kind、minutes、demo、difficulty、tags、source、answer、rubric、media、graph 可选。试卷 ID 全库唯一，题目 ID 在试卷内唯一，小问 ID 在题目内唯一。' },
  { title: 'AnswerSubmission', purpose: '答卷及批改请求', example: submissionExample, fields: '提交对象包含 type、schemaVersion、subjectId、examId、attemptId、set（完整 QuestionSet 快照）、mode、startedAt、exportedAt、elapsedMs、maxScore、answers、gradingPrompt。交卷后加 submittedAt。answers 按题携带 questionId、unanswered、selected、text、images、parts。images 包含 id、name、rotation、dataUrl。ZIP 可同时使用 path 指向压缩包内的原始图。' },
  { title: 'GradingResult', purpose: '批改结果导入', example: gradingExample, fields: '必填 type、schemaVersion、subjectId、examId、attemptId、gradingId、results。对每题恰好提供一条 questionId 和 score；有小问时须提交全部 parts（含 id、score，可选 feedback）。得分非负、最多两位小数，且不得超过相应满分。gradedBy、advice 与每题的 correctAnswer、explanation、deductions、errorTypes、weakTags 可选。缺题、未知 ID、重复批改和超分会被拒绝。' },
]

export const sampleScope: Pick<QuestionSet, 'subject' | 'chapter' | 'section'> = {
  subject: questionExample.subject, chapter: questionExample.chapter, section: questionExample.section,
}

