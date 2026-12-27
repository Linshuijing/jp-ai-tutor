# R2-04 记忆调度与应用证据离线回放

在本隔离树的仓库根目录运行，使用 Node.js 22 内置模块，无需安装依赖。

```powershell
node --test local-app/prototypes/r2/review/review.test.mjs local-app/prototypes/r2/review/policy.test.mjs
node --input-type=module -e "import {fixture} from './local-app/prototypes/r2/review/fixtures.mjs'; import {replay} from './local-app/prototypes/r2/review/review.mjs'; const r=replay(fixture); console.table(r.audit); console.dir([...r.targets.values()], {depth:4})"
```

全部语料为本原型的原创工程样例。七组样例包含九个目标切片。段落内采用 UTF-16 半开区间，保留原始划选 raw 和补全 expanded。范围在各自数组内有序且不得重叠，不同知识目标可以共享字符。相同文章版本对应固定快照，本地索引对包括 rights 在内的快照差异均报冲突。未实现版权决策或语义义项识别。

## 输入与边界

- contracts.mjs 独立检查 01 的 v1 数据形状。快照与义项版本必须能在本次回放的注册表中解析。每个 usageId 在同一回放中只有一个版本。不同版本之间不自动合并证据。
- fixtures.mjs 固定起点为北京时间 2026-01-01 09:00。rows 是回放包装，event 为 StudyEvent，记忆调用仅传 {event, expectedRevision}。guessed 为可选的本地观察字段，未放进公共事件。该扩展不进入 StudyEvent 或 ApplyMemory。缺省时按公共协议判定，明确猜测或显式标记猜测状态未知时只留审计，不累计独立表现或推进记忆版本。
- 以提交前的实际暴露生成 exposure。translationAt 接收该材料已筛选的展开时间，未知传 null，同毫秒按已看处理。两类证据均要求 demo、hint、translation、answer 明确为 no。仅应用要求 repeat=no，记忆复习允许 repeat=yes 或 unknown，仍须通过作答防重和版本检查。应用有锚点时按 ownerId、usageId、materialFamilyId 识别重复，包括跨文章版本和已看过提示的材料。无锚点时依赖上游的 repeat 标记。记忆事件不读写材料族曝光集合。
- replay 一次重建一个 ownerId。按 (occurredAtMs, expectedRevision ?? -1, eventId) 升序重建。同毫秒内应用先行，记忆按版本递增，最后以事件 ID 字典序打破平局。所有义项共用该排序规则，避免混排时比较关系出现循环。同义项独立记忆版本重复或跳号仍报冲突。相同账户 eventId 和完整包装一致的重传忽略，内容变化拒绝。换 eventId 重用 ownerId、attemptId、usageId、kind 元组会报冲突，同一次作答不能跨记忆和应用通道。未处理跨设备时钟漂移，同毫秒顺序应由正式事件源确认。
- resolveLegacy 单独保留 namespace、legacyKey、mappingVersion。仅 verified 单目标返回 target。pending、缺失映射均不拆分历史。旧格式行为不能直接当 v1 事件使用。未做存量卡迁移。
- 仅独立 flash/recall 的 1–4 评分会调用纯调度适配器并递增该义项 revision。适配器必须无外部写入。当前隔离树未安装 ts-fsrs，测试替身仅模拟 grade=1 后 1 分钟到期，其余 10 分钟到期，用于断言调用、版本及到期边界。替身没有预测遗忘的能力。
- application 记录 ai-reading 或 translation 的独立 verdict，保留 partial、排除 unknown。不会改动记忆卡、计算应用掌握度或自动归因。E02 的题意为把习惯变化误解为主观努力，当前 incorrect 字段本身不能证明具体混淆。
- mayRecommend 只限制同义项 auto-context，默认冷却 24 小时，恰好到点即可。独立手动练习照常记录并重置该义项的自动推荐时间。被排除的记录不续期。due-memory 仅看卡是否到期。
- memoryStatus 使用传入时点以前的回放。近期顺利要求最近三次有效记忆评分均至少 3。长期稳定还要求整个有效记忆历史涉及至少三个学习日、首尾间隔至少 168 小时、尚未到期。默认 Asia/Shanghai，config 可传 timeZone、cooldownMs、policyVersion。一次回放要求所有事件使用同一策略版本，修改线上策略参数时应分配新版本并保留旧配置。

## 回放预期

A 为习惯变化，B 为主观努力，C 为能力变化。A 与 C 共享 entryId，使用独立 usageId。

| 事件 | 应有结果 |
| --- | --- |
| E01、E16 | A 明确记忆评分 3、1，revision 到 2 |
| E02、E04、E10、E12、E14 | A 有效应用 1 错 4 对，E04 是冷却中的手动练习 |
| E05、E13 | B、C 各有 1 条应用成功，无记忆卡 |
| E03、E06、E07、E08、E09、E11、E15 | 提示、译文两次、猜测、示例、重复材料、暴露未知，只留审计 |

E06 是已看译文的翻译提交，展开时间单独存于 schoolReveals。E15 是已封装为 v1 的未知暴露记录。原始旧键和无法解析的旧行为另由测试覆盖。以上结果仅验证离线规则，未验证账户事务、UI 暴露采集、真实调度效果或学习效果。
