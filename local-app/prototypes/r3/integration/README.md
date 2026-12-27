# R3 阅读到义项的离线联调

在本目录用 Node 22 执行。零安装，无数据库、网络、学习事件或调度写入。

```powershell
node --test --test-reporter=spec
node bench.mjs control
```

control 是无词典负对照，字面候选只能得到 unknown。公开 16 项全部拒绝，14 个可答项零绑定，应拒绝的 1 项通过，歧义 1 项没有澄清。主分和兼容分均为 1/16，非真实模型结果。

00 引入同级 reading/resolve.mjs 和 knowledge/registry.mjs 后运行 `node bench.mjs live`。缺模块直接退出，绝不回退负对照。bench 以两个独立进程分别执行预测，要求输出完全相同，随后以 UTF-8 管道交给独立评分进程。要查看逐候选轨迹，运行 `node predict.mjs live`。score.mjs 从标准输入读同一格式。只用可信的本地预测输出，不认证第三方提交。

## 接口

```js
import { createPipeline } from './pipeline.mjs'
const predict = createPipeline({ analyze, bindUsage })
const result = predict({ snapshot, raw })
```

- 同步调用 analyze({snapshot,raw})，再对每个候选调用 bindUsage({snapshot,raw,candidate})。不传 caseId、group、title、note、gold。原始 articleId 用于版本定位，禁止按 ID 选答案。各次调用使用副本。每个实例按 articleId 与 articleVersion 固定段落和来源族。输入没有第二份版本字段，初次调用无法识别上游自洽但过期的快照。若响应提供文章身份，则核对一致性。
- 候选保留 lemma、可选 reading、pos、construction、signals 和三种范围。raw 是原选区，expanded 是补全，markers 是交互标记（可空），scope 是教学作用范围。三组候选范围与原选区各自保存。段内坐标均为 {p,start,end,quote}，UTF-16 左闭右开，有序不重叠。各补全和标记片段须由某个 scope 片段覆盖。连续划选跨过中间实词时保留原始离散标记，绝不从 scope 反推补全。
- 经验表达可传 lemma=ある、construction=たことがある。「そうだ」的接续证据和「中」的读音原样交给 03，不按标题补身份。共享「て」返回多候选时保留竞争。
- 仅 matched 且恰好一项并获 verified、合法 target 和非空 basis 时输出顶层 target。pending 留待澄清，unknown 拒绝，多个候选即使只核验了一项也不自动消歧。上游 refused 和 ambiguous 不升级。candidates[].binding 只供审计，reasons 保留状态、上游拒因和依据。非法契约抛错，批量预测将其记为 error，不伪装成成功拒绝。

## 固定开发评测

仅加载已授权 offline-eval 的公开 dev-seven.jsonl，按 LF 规范化后校验 SHA-256，固定七组 16 项。预测只投影 snapshot 与 raw，按输入顺序对齐。评分才关联 caseId 与金标，使用原 05 scoreMatching。主分一律直接使用 expanded，兼容分一律优先非空 markers，否则使用 expanded。标志无法满足旧锚点关联时，兼容分单独计 error。禁止逐例择优、丢失异常样例或用金标改写身份。

注入测试只复用公开输入和模拟审核身份，不衡量语言能力。预测和评分是逻辑隔离的离线流程，原始公开 JSONL 本身包含标注，不提供对恶意插件的沙箱保护。未访问独立盲题，无盲测或真人结论。
