# StudyLoop · 让 AI 学习形成闭环的学习工作台

连接 AI 教学、出题、答题、批改与复习，让每一次练习都有反馈、每一次学习都有延续。

**[快速开始](#快速开始) · [示例试卷](examples/route-map.json) · [数据协议](docs/AI_PROTOCOL.md) · [部署与聊天接入](docs/CHAT_PLUGIN.md) · [MIT](LICENSE)**

**StudyLoop — An AI-powered learning workspace.** The standalone app runs without an AI API key; an optional authenticated Worker enables per-user MCP tools, tasks and cloud materials.

## 3.2.0 · 独立公开版

- 保留现代书房界面；新增知识图谱（托管版）、稳定节点布局和先修箭头、笔尖与橡皮擦指针、批改发送性能改进、扫描页离线 OCR 校对及自定义资料来源。详见 [更新记录](CHANGELOG.md) 与 [通用教学 Skill](skills/studyloop-tutor/SKILL.md)。
- 此版本不包含私人站的 BYR Docs 专属授权或下载入口；资料库支持自行配置资料网站，手动导入有权保存的文件；网盘、磁力和种子仅记录本地引用，不自动下载。云端功能需自行部署。
- 试用请使用下方本地启动方式或公开演示；公开演示不连接任何私人站和真实题库。

## 当前正式版功能

- 科目书架、紫藤/青岚配色、日间/夜间主题、分栏答题与手写图片。
- 今日学习任务（托管版）：科目、章节、优先级、用时、试卷关联与完成状态；MCP 先预览再确认。
- 云端资料库（托管版）：PDF、DOCX、图片分类、预览、检索、引用和导出；需部署者自备私有对象存储及数据库。扫描件可按页下载 Windows 离线 OCR 包、校对后将文字写入索引；不同系统亦可手动转录。
- 可选用 `deepseek-flash` 出题、拍题导卷、批改文字和手写答卷、点评订正、诊断错题与生成专项练习。也可以继续通过 MCP 或导入评分 JSON 完成批改。
- 分级答题提示：每题和每小问三级递进引导，提前查看解答需明确确认并锁定对应作答，考试模式关闭提示。记录独立、辅助完成和查看解答，不修改分数；旧题使用明确标注的通用引导。

- 学习记录：批改跟进、错题复习、可选的七天进度接力。其他 Agent 的真实互通仍需客户端授权与适配。

知识图谱和直接聊天学习同步需自行配置托管站、数据库及受支持的 MCP 客户端，公开静态演示只支持本地答题功能，不连接任何私人站。

**[在线交互演示](https://darthsea.github.io/StudyLoop/demo/)**（独立虚构样题，离线提示，不连接正式站或 AI API）。

详见 [学习功能说明](docs/LEARNING.md) 与 [自托管和插件配置](docs/CHAT_PLUGIN.md)。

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
3. 交卷后可手动批改，或配置模型后点击「AI 一键批改」。使用其他聊天工具时，可导出答卷与批改提示，再导入返回的 `GradingResult`。
4. 进入「错题本」查看扣分原因、写订正或安排复练。重新练习会创建新答卷，保留原作答。

### 使用 DeepSeek 出题和识图

1. 在「设置与备份 → AI 模型对接」核对接口地址和模型。默认接口为 `https://api.deepseek.com`，文本和识图模型均为 `deepseek-flash`。若页面显示「服务端已预置密钥」，使用默认配置时可留空密钥。
2. 按需点击「测试 LLM」和「测试 VLM 识图」。识图测试会发送一张合成色块图并核对颜色。测试使用表单中的值，只有点击「保存 AI 配置」才会保存修改。
3. 在「题目导入与编辑」中选择「AI 出题与识图」，填写要求生成 1–20 道题，或一次上传最多 6 张试卷图片。点击「AI 生成并预览」，核对题目、答案和评分标准，再确认导入。
4. 批改后可在订正页请求 AI 点评，在错题本生成强化卷。托管版资料库还支持对当前页面进行识图校对，以及根据资料改编题目。

点击测试或 AI 功能会将相应内容发送给指定模型服务，可能产生费用。仅发送可以分享的答卷、图片和资料。本机密钥保存在当前浏览器的 `localStorage`，不随题库备份导出。共用设备用完后请清除本机密钥。更换接口后请重新填写密钥。

静态版由浏览器直接连接接口，需要上游允许跨域请求。托管版使用同源 `/api/studyloop/ai`，可在服务端设置 `DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL` 和 `DEEPSEEK_MODEL`。服务端密钥仅限预置地址使用，其他地址需自备密钥。MCP 嵌入面板不提供外部 AI 直连入口。

## 运行方式

| 场景 | 命令 | 数据与功能 |
| --- | --- | --- |
| 本地开发 | `npm run dev` | 浏览器本地题库、自动保存、计时、批改与复习 |
| 离线使用或静态部署 | `npm run build`，然后 `npm start` | 生成 `dist/`。可复制到静态服务器，Windows 也可在构建后双击 `Start-StudyLoop.cmd` |
| 个人托管和 MCP 面板 | `npm run build:hosted` | 生成 `hosted-dist/server/index.js`，需要独立的数据库、私有对象存储和可信的登录服务，见[托管说明](docs/CHAT_PLUGIN.md) |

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
npm run test:ai
```

`npm run test:ai` 会构建静态版和托管版，运行本地模拟接口、图片转码及浏览器测试。该命令不读取真实密钥，也不调用付费接口。

`npm test` 构建托管版，运行协议、资料 API 和学习任务测试；浏览器测试使用隔离浏览器和测试数据库。需要 Chrome、Edge 或 Chromium。可通过环境变量 `STUDYLOOP_CHROME` 指定浏览器可执行文件。只跑协议测试时，先执行 `npm run build:hosted`，再执行 `npm run test:protocol`。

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
