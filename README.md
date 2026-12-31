# 知読 Chidoku · 日语精读与自适应复习

## V1.3 本地入口

进入 `local-app` 运行 `npm run dev`，打开[四主题学习首页](http://127.0.0.1:4195/)。首页「N1 / N2 / N3 真题选卷」提供 95 场、968 篇与 1,931 道阅读题。右上角阅读设置可进入原限时训练和考研 203。词典与审核快照仅在本机使用。

精读时可切换整词与基础分词，查看活用、搭配和分散语法，从知识库真题用例返回原句。N3 有 5 场仅供对照参考答案，2020 年 12 月卷可作答和复盘，保留重号且不判分。参阅 [N3 导入与复核](docs/JLPT-V1.3-N3导入与复核.md)、[分层教学划分与全库复核](docs/JLPT-V1.3教学划分.md)、[V1.3 启动、验证与回退](docs/JLPT-V1.3版本说明.md) 和 [阅读数据复核清单](docs/JLPT-V1.3数据校验与待复核清单.md)。下文保留考研 203 的历史说明，历史发布记录不代表当前代码已上线。

## 原考研日语 203 项目

这是此前已在做的日语毕设版本，2026-12-25 从 `D:/graduation/日语精读203/local-app` 导入到 `D:/project/jp-ai-tutor`，作为三个项目中的日语毕设仓库继续迭代；原目录保留未动，作为只读备份。

## 现在是什么

- 面向考研日语 203 的真题精读工具：2009—2026 年真题文章（106 篇），划句/划词讲解、考点地图、题库刷题、AI 笔记测试题、学习记录与复习调度（FSRS）。
- 形态：客户端 Vite + React 18 + TypeScript；服务端 Node.js `server.mjs`（端口见 `.env`，示例 8082）；数据在 `local-app/data/`；本地学习库 `local-app/.private/study.sqlite3`。
- 已被部署到千问办公 Pages（域名与发布步骤见 `AGENTS.md` 上文）。**本次导入不触发发布**，线上站点保持原样。

## 目录

| 路径 | 内容 |
|---|---|
| `local-app/` | 应用本体：`src/` 前端、`server.mjs` 服务端、`shared/` 共享逻辑、`scripts/` 语料/词表/考点构建脚本、`tests/`（21 个测试文件）、`data/` 语料与词表 |
| `local-app/分级精读设计与演示.md` | 分级精读设计与演示 |
| `local-app/个性化训练与诊断.md` | 个性化训练与诊断 |
| `local-app/账户与数据说明.md` | 账户与数据说明 |
| `docs/thesis/` | 毕设方案（完整设计方案、系统工程实现方案、申报书课题内容、提示词设计） |
| `AGENTS.md` | 项目长期约定与详细技术说明（原 50KB 合作笔记，顶部新增协作/Orca 工作流一节） |

`local-app/node_modules/`、`dist/`、`web/`、`.qw-pages/`、`.env`、`.private/`、`data/*.sqlite3*` 均已复制到本机以保持可直接运行，但被 `.gitignore` 忽略、不入库。

## 怎么运行

```powershell
cd D:/project/jp-ai-tutor/local-app
npm test              # 先 build 再跑 21 个测试文件（需 Node >= 22）
npm run typecheck
npm run dev           # 本地开发（vite）
npm start             # 或双击 启动网站.cmd：node --env-file=.env server.mjs
```

`local-app/.env` 含模型接口地址与密钥（本机文件，不提交）。需要更换 key 时只改本地 `.env`。

## 协作分工（简要）

- **Codex（Orca 主会话，gpt-6.3-astra）**：需求、架构、讲解/判题/复习调度等核心逻辑、疑难问题、审查与验收；只跟它对接到人。
- **默认 Codex 直接开发**；只有机械、量大的活（批量数据脚本、逐文件清洗、重复性补测试）或上下文已满时，才由 Codex 临时叫 **OpenCode（bailian-token-plan/qwen3.8-flash）**，通过 `opencode run --dir local-app -m ...` 派发并回验收。平时不需要你操作 OpenCode。
- 详细规则见 `AGENTS.md` 顶部一节。
