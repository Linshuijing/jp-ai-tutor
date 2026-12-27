# 七组知识样本与旧键投影

在此目录使用 Node 22 运行。无需安装依赖。

```powershell
node --test knowledge-resolver.test.mjs
node check-knowledge.mjs
```

- `seven.mjs` 提供 15 个候选词条、22 个候选用法和 21 句原创测试文本。读音、接续、例句和允许表形仅用于回归，尚未人工核验。表形不能独立决定语义。
- `synthetic-legacy.mjs` 模拟 35 个旧键及一个孤键。全部待审场景和显式模拟核验场景分别运行。后者用独立的假核验表提供 22 个 verified 映射，绝不按候选数推断。另有 6 条模拟单事件决定。所有旧键、用户、事件和排期均为合成数据。
- `check-knowledge.mjs` 仅从本树的 `src/n2/sample.json` 读取真实样本，按旧材料坐标检查区间和关系端点。真实计数、原创候选数和模拟结果分开输出。不读取外部 SQLite 或账户数据，不对真实旧收藏做推断。
- `knowledge-resolver.mjs` 只生成内存视图。原记录与排期始终保留在 `legacy` 中。未核验、未知或不匹配的映射不会分配新排期。调用方应提供可信且不可变的版本化注册表，解析器不会从事件负载接受批准决定。

## 接口

`createResolver({ targets, aliases, snapshots, decisions })(legacyRows)` 返回按所有者及事件 ID 稳定排序的数组。相同事件幂等，同 ID 不同内容抛错。输入的 targets、aliases、snapshots 和 anchor 分别对齐 01 的 Usage、LegacyAlias、Snapshot 和 Anchor。多段按段序和段内 UTF-16 半开偏移排序，raw 每段须与 expanded 至少一段相交。不同用法可共享字符。

旧事件行含 ownerId、eventId、namespace、legacyKey、mappingVersion 和原排期，可带 anchor。单事件决定使用相同身份、完整 anchor 及 verified target，要求该目标属于待审核候选，按原文快照检查后只绑定该事件。仅相同文章版本和完整 raw、expanded 匹配才会返回 event-only。版本号依赖上游保证内容不可变。

结果为 verified、pending、unresolved 或 event-only。只有 verified 和 event-only 带目标。event-only 不改变旧键映射，所有结果均不修改学习状态。这里没有生成 StudyEvent 或 ApplyMemory，缺失的真实作答、暴露信息和排期版本无法由旧键推导。原型不做语义自动识别、审核授权、持久化或正式迁移。
