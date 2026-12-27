# R3 七组语义注册表

在此目录运行 `node --test registry.test.mjs evaluation-target.test.mjs`。只使用 Node 和本树的 R2 契约、候选元数据及只读样本。无需外部词典或账户。

## 绑定接口

`registry.mjs` 同步导出 `bindUsage({ snapshot, raw, candidate })`。候选含 lemma、可选 reading/pos/construction、expanded、markers、scope 和 signals。三组范围均按段内 UTF-16 半开区间核查，markers 允许为空。raw 必须与 expanded 相交，expanded 和 markers 须在 scope 内。规则可读取选区前后的局部原文。signals 仅做类型检查。

- verified 表示原文在本原型规则下支持唯一的 target，basis 给出依据。词典仍为候选状态，返回值不改变审核、收藏或复习。
- pending 表示已登记词族存在歧义、证据不足或候选信息冲突。unknown 表示规范名未登记、快照或锚点无效。两者都没有 target。
- 02 提供的经验形式可用 lemma ある 和 construction たことがある。A4 独立于 A1 存在、A2 连体词和 A3 判断。单独选中共享的「て」时，F1 和 F2 都保持待审。G1 要求两段标记及对应的前后词形。
- 可选的请求或候选 articleId、articleVersion 必须与快照一致。公共 Candidate 本身不强制携带这两项。两版文字和坐标恰好相同时，缺少版本信息的旧请求无法由绑定器独立识别。调用者应保存不可变快照。使用权限由上游决定。
- 只覆盖有限词形和搭配，不能全面识别复合词、长距离修饰、隐喻或日语语用。测试验证公开开发样本、原创变体和本树 8 个真实语境的规则行为，未测保留集准确率。

## 旧身份与证据

`catalog.mjs` 继承 R2 seven.mjs 的 22 个完整身份，新增 A4，合计 16 词条、23 用法。registry 中每项含 source、读音、接续及释义。旧 ID 不由标题重新计算。

`legacyCrosswalk()` 返回 11 个可追溯到 src/n2/sample.json 节点的旧键。source 为节点路径，standardRef 只抄录现有指针，未核验外部数据库。alias 使用 R2 的 namespace、legacyKey、mappingVersion 及 pending.candidates。所有映射都待审。旧「ある」动词节点含判断句否定，不能整卡归入 A1。候选没有写回权限。

## 评测命名空间 v1

`registry.mjs` 和 `evaluation-target.mjs` 均导出纯函数 `toEvaluationTarget(target)`、`evaluationCrosswalk` 和 `evaluationMappingVersion`。对照表基于 R2 公开用法定义和本树公开开发词义名。内部身份与公开身份均固定版本 1，完整三元组精确匹配。未知身份、非等价或版本错误返回 null。函数不读取题目、输入语境、预测状态或评分。调用者须保留原始 target 和原始评分，并把映射后的结果单列。null 表示没有可用对照，不代表绑定正确或错误。

| 内部身份 | 对照目标或 null | 语义依据 |
|---|---|---|
| aru.v / A1 | aru / aru.exist | 存在、有 |
| aru.det / A2 | null | 某个是限定用法 |
| dearu.cop / A3 | null | 判断句不等于存在 |
| ta-koto-ga-aru.g / A4 | koto-aru / koto-aru.experience | 过去经验 |
| naka.n / B1 | naka / naka.inside | 名词なか，内部 |
| juu.suf / B2 | null | 全范围或期限不同于活动进行中 |
| chuu.suf / B3 | chuu / chuu.during | 活动进行期间 |
| kakeru.v / C1 | null | 无独立悬挂目标 |
| kakeru.v / C2 | kakeru / kakeru.phone | 打电话 |
| kakeru.v / C3 | null | 花费没有对照 |
| kakeru.v / C4 | kakeru / kakeru.wear | 佩戴眼镜等 |
| kakeru.lack / C5 | null | 抽象不足没有对照 |
| kakeru.aux / C6 | null | 动作未完成不同于普通动词 |
| kakeru.lack / C7 | null | 器物缺损没有对照 |
| souda.g / D1 | sou / sou.hearsay | 传闻 |
| souda.g / D2 | sou / sou.appearance | 样态 |
| youninaru.g / E1 | null | 能力变化只占泛化 change 的一部分 |
| youninaru.g / E2 | null | 习惯或状态变化排除了能力，change 边界未明确 |
| younisuru.g / E3 | null | 主动设法做到还包括一次性努力，宽于 habit |
| kaze.hiku / F1 | kaze-hiku / kaze-hiku.catch | 感冒搭配 |
| teshimau.g / F2 | null | 非预期结果未必有遗憾，宽于 regret |
| teshimau.g / F3 | null | 完成义不能替换为遗憾 |
| bahodo.g / G1 | ba-hodo / ba-hodo.degree | 关联程度变化 |
