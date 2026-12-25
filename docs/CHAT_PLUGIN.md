# 独立托管与聊天接入

如果只需要本地答题、手动批改和错题记录，直接使用[静态版](../README.md#快速开始)即可。下文面向需要在聊天中导入试卷、打开原生面板或回传评分的开发者。

## 准备自己的环境

1. 在支持 Worker 和 MCP 的托管环境中使用自己的项目。将独立数据库绑定到 `DB`，按文件名顺序应用 [0000](../drizzle/0000_studyloop_imports.sql) 和 [0001](../drizzle/0001_studyloop_review.sql) 迁移。
2. 使用 ChatGPT Sites 时，将 [hosting.example.json](../.openai/hosting.example.json) 复制为 `.openai/hosting.json`，用自己项目的 ID 替换占位符。真实配置已加入 Git 忽略清单。
3. 运行 `npm ci` 和 `npm run build:hosted`。生成的 Worker 入口为 `hosted-dist/server/index.js`。需要约定目录 `dist` 的发布工具可在干净的发布工作区执行 `node scripts/build-hosted.mjs dist`。发布时保留托管清单和数据库迁移。
4. 将站点设为仅允许预期用户访问，并在支持的客户端连接自己部署的 MCP 服务。确认未登录访问会被拒绝，再使用个人资料。参考 [OpenAI 插件扩展文档](https://developers.openai.com/plugins/build/extensions)。

**登录边界很重要。** [Worker](../worker/studyloop.ts) 依赖受信任的托管入口设置 `oai-authenticated-user-id`。自行移植时必须验证登录身份，清除外部请求带来的同名标头，再由可信入口写入账号标识。不要把仅依靠该标头的 Worker 直接暴露到公网。数据库按账号区分记录。离线版没有这层登录服务。

仓库只包含示例配置和创建表的迁移脚本。克隆仓库不会获得任何现有站点的账户、数据库或插件连接。桌面配对是可选功能，仓库保留站点侧入口和接口，外部桌面连接程序需另行配置。

## 从试卷导入到批改

在已连接相应工具的学习对话中，可以这样提出请求。

> 请查询 StudyLoop 的科目和章节，生成一份带权图练习，包含一道选择题和一道分小问计分的综合题。保存后在本对话打开答题面板。

| 工具 | 行为 |
| --- | --- |
| `list_studyloop_catalog` | 查询当前账号的科目、章节和最近导入 |
| `import_question_set` | 校验试卷和层级 ID，保存可用的会话来源 |
| `open_studyloop` | 打开最近试卷、指定试卷或指定答卷 |
| `studyloop_workspace` | 面板内部调用，上传图片、交卷并查询结果 |
| `get_studyloop_submission` | 使用答卷和批改编号分页取卷，返回对应手写图片 |
| `save_studyloop_grade` | 校验题目和小问编号、总分及重复写入，再保存评分 |

草稿保存在作答入口所在浏览器的本地存储中。启用交卷同步后，答卷与手写图副本会保存到部署者自己的数据库。若客户端允许，原生面板通过 `ui/message` 向当前对话请求批改。已绑定来源的答卷在读取和写回时需通过会话校验。只有保存工具返回成功回执后才算完成入库。

客户端可能不支持消息发送、图片附件或自动收起面板。遇到超时先查询批改结果，再决定是否补发。独立网页可以复制批改请求到原对话，也可以导出答卷、导入评分 JSON 或手动批改。具体数据格式见 [AI 协议](AI_PROTOCOL.md)。
