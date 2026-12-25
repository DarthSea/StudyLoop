# StudyLoop

一套本地优先的学习工作台。把试卷导入浏览器，逐题作答，交卷后手动评分或请 AI 批改，再按失分知识点复习。

**[快速开始](#快速开始) · [示例试卷](examples/route-map.json) · [数据协议](docs/AI_PROTOCOL.md) · [部署与聊天接入](docs/CHAT_PLUGIN.md) · [MIT](LICENSE)**

StudyLoop is a local-first practice workspace for structured exams, handwritten answers, grading and mistake review. The standalone app runs without an AI API key. An optional Worker adds per-user imports and MCP tools.

## 快速开始

推荐使用 Node.js 24 和 npm。以下命令适用于 Windows、macOS 和 Linux。

```sh
git clone https://github.com/DarthSea/StudyLoop.git
cd StudyLoop
npm ci
npm run dev
```

在浏览器中打开 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)。首次打开时，题库中有一份 **图论入门 · 沿河投递路线** 示例卷。第二题包含带权图、边权表和两个分别计分的小问。

### 试做一份卷

1. 打开「科目与试卷」，选择示例卷，点击「开始作答」。练习模式可以随时离开再继续。
2. 选择题可按 A–Z 作答，方向键切题。主观题可输入 Markdown 和 LaTeX，或粘贴、拖入手写截图。
3. 交卷后可直接手动批改。若使用外部 AI，导出答卷与批改提示，按需附上图片或 PDF，再导入返回的 `GradingResult`。
4. 进入「错题本」查看扣分原因、写订正或安排复练。重新练习会创建新答卷，保留原作答。

## 运行方式

| 场景 | 命令 | 数据与功能 |
| --- | --- | --- |
| 本地开发 | `npm run dev` | 浏览器本地题库、自动保存、计时、批改与复习 |
| 离线使用或静态部署 | `npm run build`，然后 `npm start` | 生成 `dist/`。可复制到静态服务器，Windows 也可在构建后双击 `Start-StudyLoop.cmd` |
| 个人托管和 MCP 面板 | `npm run build:hosted` | 生成 `hosted-dist/server/index.js`，需要独立的数据库和可信的登录服务，见[托管说明](docs/CHAT_PLUGIN.md) |

静态版不绑定任何在线账号。数据保存在当前浏览器的 IndexedDB 中，换浏览器、域名或端口时可能看不到原来的记录。迁移前请在「设置与备份」导出完整备份。备份可能含答题原文和手写图片，请单独保管。

## 自己出题

可以在网页中手动建卷，或按 [QuestionSet 示例](examples/route-map.json) 编辑 JSON。导入新卷时请改用新的 `exam.id`。题目和小问各有独立 ID，批改时沿用原 ID。

| 交换格式 | 用途 |
| --- | --- |
| [QuestionSet](docs/schemas/QuestionSet-schema-v1.json) | 科目、章节、小节、试卷与评分标准 |
| [AnswerSubmission](docs/schemas/AnswerSubmission-schema-v1.json) | 试卷快照、答卷编号、答案与图片 |
| [GradingResult](docs/schemas/GradingResult-schema-v1.json) | 逐题与小问得分、反馈、扣分原因和复习建议 |

[AI 对接说明](docs/AI_PROTOCOL.md)提供出题和批改模板。只把准备分享的资料交给外部模型。

## 开发与验证

```sh
npm run build
npm test
```

`npm test` 构建托管版，在临时数据库和隔离浏览器中检查导入、权限、评分校验、公式显示与草稿恢复。需要 Chrome、Edge 或 Chromium。可通过环境变量 `STUDYLOOP_CHROME` 指定浏览器可执行文件。只跑协议测试时，先执行 `npm run build:hosted`，再执行 `npm run test:protocol`。

| 目录 | 内容 |
| --- | --- |
| `src/` | React 界面、题库、答题、错题与统计 |
| `src/model.ts`、`src/storage.ts` | 数据校验、快照、本地存储与备份 |
| `worker/`、`drizzle/` | 可选的 Worker、MCP 工具和数据库迁移 |
| `tests/` | 示例输入、浏览器与协议测试 |
| [DESIGN.md](DESIGN.md) | 阅读排版、题目和交互规范 |

欢迎带上复现步骤和脱敏示例提交 Issue 或 Pull Request。请勿上传个人备份、真实答卷、账号标识或访问凭据。详见[贡献指南](CONTRIBUTING.md)。

## 许可

项目代码使用 [MIT 许可证](LICENSE)。依赖与字体遵循各自的[第三方许可声明](THIRD_PARTY_NOTICES.txt)。个人导入的试卷、答卷与笔记由使用者自行管理。
