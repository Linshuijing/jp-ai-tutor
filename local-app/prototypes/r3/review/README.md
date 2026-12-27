# R3-04 真实 FSRS 离线回放

在隔离树根目录，用 Node.js 22 运行。将第一个命令中的占位符替换为已有的项目 node_modules 目录。只读加载其中 ts-fsrs 包的 ESM 入口，无需安装依赖。

```powershell
$deps = '已有项目的 local-app/node_modules 绝对路径'
node local-app/prototypes/r3/review/fsrs.test.mjs "$deps"
```

也可以通过环境变量向 Node 测试进程显式传递相同目录。

```powershell
$env:R3_NODE_MODULES = $deps
node --test local-app/prototypes/r3/review/fsrs.test.mjs
```

## 接口与验证边界

- `await loadFsrs(nodeModules)` 返回 `{version, fuzz, run}`。对应隔离树 local-app/package.json 的 devDependencies 固定版本为 5.4.2，运行库自报 v5.4.2 using FSRS-6.0。路径缺失、包无法读取或版本不匹配时测试失败，不寻找备用依赖。
- `run(events)` 从空状态调用 R2 的 replay。默认传入 R2 的 16 条原创行为。显式传入时使用相同的 ownerId、usages、snapshots 和事件包装格式。沿用 R2 对暴露、幂等、版本、义项、时区和推荐冷却的处理。没有引入新决策规则。
- 仅接入 R2 的调度注入点，使用与项目记忆模块相同的 `fsrs({enable_fuzz:false})`、`createEmptyCard(now)` 和 `scheduler.next`。每次把完整原生卡传给下一次调度，结果在 `targets.get(usageId).card` 下保存 `{native, dueMs}`。R3 不引用 R2 的模拟调度函数。
- 测试只在内存运行，不涉及真实用户、模型、保留集、正式账户事务或跨设备同步。通过测试只能证明指定事件序列和依赖版本下的离线调度行为，不能估计学习收益。

## 固定向量实测

起点为 2026-01-01T01:00:00.000Z。10 项 Node 测试分别在 UTC、Asia/Shanghai、America/Los_Angeles 三个宿主时区通过，R2 学习日策略保持 Asia/Shanghai。

| 用例 | 原生卡结果 |
| --- | --- |
| R2 完整回放 | 16 条中仅 E01 的 flash 评分 3 和 E16 的 recall 评分 1 推进记忆，另外 7 条独立应用、7 条排除记录未改变卡片 |
| 同一词条不同义项 | naru.habit 与 naru.ability 混排后和各自单独运行的完整状态逐字段相同 |
| 同毫秒先 3 后 4，事件 ID 反序 | 复习 2 次，2026-01-05T01:00:00.000Z 到期 |
| 第 0、3、7 天分别评 3、3、4 | 最后间隔 43 天，2026-02-20T01:00:00.000Z 到期，恰好到期时 R2 记忆状态转为待验证 |

E01 的 10 分钟和 E16 的 1 分钟恰好与 R2 替身延迟相同。因此另断言 E16 的原生 reps=2、elapsed_days=10、stability=0.75916016、difficulty=7.39450274 以及同毫秒和跨日的真实间隔，避免仅凭这两个时间误认真实库接入成功。升级库时需显式复核固定向量。
