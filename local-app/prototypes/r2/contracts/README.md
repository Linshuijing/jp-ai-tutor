# 知読第二轮公共契约 v1

在本目录用 Node.js 22 运行 `node --test`。无需安装依赖。类型见 contracts.ts，原创样例见 fixtures.json。仅测试合成身份，不要传入真实学习数据。

## 直接校验

```js
import { readFileSync } from "node:fs"
import { validateAnchor, toArticleSpan, createRegistry } from "./validate.mjs"
const f = JSON.parse(readFileSync("./fixtures.json", "utf8"))
validateAnchor(f.grammar, f.snapshot)
console.log(f.grammar.expanded.map(x => toArticleSpan(x, f.snapshot)))
const registry = createRegistry()
registry.register(f.snapshot)
registry.application("fixture-learner", f.application)
registry.memory("fixture-learner", f.memory)
```

validate.mjs 的 validateSnapshot、validateUsage、validateAlias、validateAnchor、validateEvent 和 validateApplyMemory 成功返回输入对象，失败抛 TypeError。只接受契约字段。validateAnchor 的第二参数为对应快照。事件带 anchor 时，validateEvent 和 validateApplyMemory 也必须传入对应快照。单次校验检查对象形状与引用，跨调用冲突由同一 registry 检查。

## 02 和 06 共用坐标

- articleId 与 articleVersion 一起锁定有序段落和来源族。register 复制输入并拒绝同版本改文。每段无 CR 或 LF，全文用两个 LF 连接，不归一化、不修剪。
- raw 保留实际选择，expanded 保留补全或分散锚点。两者均为非空有序数组。每个 {p,start,end,quote} 是零基、段内 UTF-16 半开区间。单段不得越界或切断代理对。跨段须拆开，同组不重叠。每段原选区至少命中一个补全片段，允许分散语法的额外锚点。
- toArticleSpan(span,snapshot) 返回篇内 {start,end,quote}。篇内起点等于段内起点加前面所有段落的 UTF-16 长度，每个段落另加 2。
- materialFamilyId 仅标识来源族。rights 独立记录具体用途及依据，可以独立修订。无依据用 {uses:[],basis:null}。校验器只验证格式，不能认证授权。

## 03 负责的身份

usageId 全局唯一，entryId 聚合词条，usageVersion 从 1 起。旧别名由 namespace、legacyKey 和 mappingVersion 确定。pending 可含零个或多个候选，单候选也不代表核验。verified 仅有一个 target。标题、standard、候选排序均不触发合并。旧笔记、题目和排期保留原键，不复制、不重算。本原型不执行映射迁移。

## 01 和 04 共用事件

- owner 参数由可信会话提供。一次作答一个 attemptId，每个目标一条 eventId，重试必须复用原事件。ownerId 与 eventId 相同但内容变化时拒绝。相同用户、作答、义项和证据种类换 ID 重放也拒绝。一个 attemptId 不得跨证据种类。重复事件在修订号校验前返回 duplicate。
- schemaVersion 固定为 1。policyVersion 标识判断策略。expectedRevision 是用户与义项的当前修订号，初始为 0。独立记忆请求 accepted 后仅在内存递增一次。
- demo、hint、translation、answer、repeat 均显式填 yes、no 或 unknown。未追踪为 unknown。按评分前暴露情况填写。应用只允许 ai-reading 或 translation，永远不进入记忆通道。另开独立作答才可提供 flash 或 recall 的 1–4 级回忆评分。示例、提示、译文、答案未经确认未暴露时拒绝新调度请求。repeat 单独记录，正常间隔复习可重复。
- createRegistry 只模拟冲突与修订号，无数据库、FSRS、认证或跨进程状态。正式集成仍需服务端核验练习来源和已审核义项，并以事务保障幂等。
