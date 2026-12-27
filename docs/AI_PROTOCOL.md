# StudyLoop AI 协议 v1

所有协议使用 UTF-8 JSON。`type` 和 `schemaVersion: 1` 必填。ID 从英文字母或数字开始，可包含英文字母、数字、短横线和下划线，最多 96 字符。数学字符串用 Markdown 数学定界符。JSON 里的反斜杠写成双反斜杠，例如 `"$\\frac{1}{2}$"`。

## QuestionSet · 导入试卷

| 字段 | 说明 |
| --- | --- |
| `subject`、`chapter`、`section` | 各自提供 `id`、`name`。与已有 ID 对应时，名称与所属层级需一致。 |
| `exam.id`、`exam.title`、`exam.questions` | 必填。试卷 ID 全库唯一。一次可导入一个对象或 1–30 个对象组成的数组。 |
| `exam.kind`、`exam.minutes`、`exam.demo` | 可选。考试类型可用「课后练习」「小节测验」「综合考试」「专项强化」，时长设 1–1440 分钟。 |
| `questions[].id`、`type`、`prompt`、`points` | 必填。题 ID 在卷内唯一。分值大于 0 且最多两位小数。 |
| `options[]` | 单选和多选至少两项，每项为 `{id,text}`，id 为 A–Z。判断题可省略，由网站显示 A 正确、B 错误。 |
| `parts[]` | 综合题至少一个小问，每项提供 `id`、`prompt`、`points`，可选 `answer`、`rubric`。小问总分等于整题分值。 |
| `difficulty`、`tags`、`source` | 可选。难度取「基础」「中等」「挑战」。tags 是字符串数组。 |
| `answer`、`rubric` | 可选或为空。答题中默认隐藏。 |
| `media[]`、`graph` | media 声明 `alt` 与 `dataUrl`，支持内嵌 PNG、JPEG、WebP、GIF 或 AVIF。graph 包含 nodes、edges，可加中文 caption。 |

题型值包括 `single`、`multiple`、`trueFalse`、`blank`、`short`、`calculation`、`proof`、`programming`、`composite`。Markdown 题干支持代码块、表格、行内数学 `$...$` 和单独成行的数学块 `$$...$$`。图论图形的节点带 `id`、`label`、`x`、`y`，坐标各为 0–100。边带 `from`、`to`，可选 `label`、`directed`。所有用到的素材应当在题目中提供。

```json
{
  "type": "QuestionSet",
  "schemaVersion": 1,
  "subject": {"id":"discrete-math","name":"离散数学"},
  "chapter": {"id":"counting-8","name":"第8章 高级计数技术"},
  "section": {"id":"counting-84","name":"8.4 生成函数"},
  "exam": {
    "id":"generating-function-example",
    "title":"生成函数自测",
    "questions":[
      {
        "id":"q1","type":"calculation","prompt":"求 $(1+x)^4$ 中 $x^2$ 的系数。","points":10,
        "tags":["生成函数"],"answer":"$\\binom{4}{2}=6$","rubric":"系数表达式 6 分，结果 4 分。"
      }
    ]
  }
}
```

## AnswerSubmission · 导出答卷

必填字段由网站自动填入。`subjectId`、`examId`、`attemptId` 确定归属。`set` 保存完整 QuestionSet 快照，含选项、小问和评分依据。`mode`、`startedAt`、`elapsedMs`、`exportedAt`、`maxScore` 记录时间与总分，交卷后提供 `submittedAt`。

`answers` 按题包含 `questionId`、`unanswered`、`text`、`selected`、`images` 和 `parts`。小问 ID 使用 `parts[].id`，分别携带文字和图片。每张图片有 `id`、`name`、`rotation`、`dataUrl`，ZIP 另提供 `path` 对应压缩包内原始图。`gradingPrompt` 随答卷提供。

## GradingResult · 导入批改

必填 `type`、`schemaVersion`、`subjectId`、`examId`、`attemptId`、`gradingId`、`results`。前三个 ID 从已交卷的答卷复制，`gradingId` 每次使用新值。results 对每题恰好提供一条 `questionId` 和 `score`。有小问时提供完整 `parts`。每小问为 `{id,score,feedback?}`。得分至少 0，与满分一致或低于满分，最多两位小数。整题未答时得 0 分，综合题各小问得分之和等于整题得分。

整份结果可选 `gradedBy`、`advice`。每题可选 `correctAnswer`、`explanation`、`deductions`、`errorTypes`、`weakTags`。建议将错误类型写为「概念理解」「公式使用」「计算错误」「审题失误」「证明不严谨」「程序逻辑」「未作答」或「其他」。可点击具体答卷的「复制本卷评分模板」预填全部 ID。

```json
{
  "type": "GradingResult",
  "schemaVersion": 1,
  "subjectId": "discrete-math",
  "examId": "generating-function-example",
  "attemptId": "请换成答卷导出的真实英文ID",
  "gradingId": "grading-example-1",
  "gradedBy": "ChatGPT",
  "advice": "练习从二项式展开识别系数。",
  "results": [
    {
      "questionId":"q1","score":6,"parts":[],
      "correctAnswer":"$\\binom{4}{2}=6$",
      "explanation":"选取 4 个因子中的任意 2 个取 $x$。",
      "deductions":"组合式正确，结果误写为 8。",
      "errorTypes":["计算错误"],"weakTags":["生成函数"]
    }
  ]
}
```

## 可复制提示词

**出题。** 请按 StudyLoop QuestionSet v1 生成试卷。每道题自包含，按需提供定义、公式、图表、代码和背景。使用唯一 ID，逐小问标分，并把参考答案和评分标准放入独立字段。只返回合法 JSON。

**批改。** 请严格按附带答卷的分值评分，计算题检查过程，证明题检查逻辑、前提与结论。小问逐项评分，指出错误位置、扣分依据、正确答案和完整解析。覆盖所有题目并复制原 ID，生成新 gradingId。按 GradingResult v1 仅输出 JSON。

**错题分析。** 请用导出的历史分数、复练与错题记录，识别重复错误，区分概念、公式、计算、审题和证明不严谨。说明各知识点的样本量和依据，按优先级制定复习计划。

**强化训练。** 根据未掌握的标签，输出 StudyLoop QuestionSet v1 专项测试，难度随历史表现调整。每道题都提供完整的解题材料。

**阶段总结。** 按科目汇总成绩趋势、已掌握和薄弱主题，写出下一阶段的复习任务和可检查的达标标准。证据不足的知识点注明样本量。

