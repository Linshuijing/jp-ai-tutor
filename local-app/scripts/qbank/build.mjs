/**
 * 题库构建：把 scripts/qbank/grammar/sec*.mjs 的语法题与原有第七、八节（副词、词组）合并，
 * 统一生成 data/qbank.json。
 *
 * 用法：node scripts/qbank/build.mjs [--check]
 *   --check 只校验、不写盘（构建流水线里用）
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const QBANK = join(ROOT, "data", "qbank.json");
const GRAMMAR = join(ROOT, "scripts", "qbank", "grammar");
const CHECK_ONLY = process.argv.includes("--check");

const SEC_NAMES = {
  1: "第一节 · 助词",
  2: "第二节 · 形式名词与副助词",
  3: "第三节 · 动词变形与自他动词",
  4: "第四节 · 补助动词",
  5: "第五节 · 授受动词",
  6: "第六节 · 「に」提示结构",
  7: "第七节 · 副词",
  8: "第八节 · 词组",
  9: "第九节 · 选择语法异同",
};

const TYPE_NAMES = {
  blank: "例句挖空",
  c2j: "汉译选日",
  usage: "用法指认",
  word: "词义匹配",
  j2c: "日译汉",
  same: "同用法例句",
  part: "成分指认",
  form: "变形选择",
};

const legacy = JSON.parse(readFileSync(QBANK, "utf8"));

/**
 * 取某节的数据；没有对应模块时回退到旧题库（渐进迁移用）。
 *
 * 模块可导出 `replaces: string[]`（考点标签）：表示只重写这几个考点，
 * 该节其余考点继续沿用旧题库。这样能一个一个考点迁移，不必一次写完整节。
 */
async function loadSection(sec) {
  const file = join(GRAMMAR, `sec${sec}.mjs`);
  if (existsSync(file)) {
    const mod = await import(`${pathToFileURL(file).href}?v=${Date.now()}`);
    const replaces = Array.isArray(mod.replaces) ? mod.replaces : [];
    if (replaces.length > 0) {
      const kept = legacy.filter((q) => q.sec === sec && !replaces.includes(q.point));
      const rewritten = legacy.length - kept.length;
      return {
        items: [...kept, ...mod.default],
        source: `新写 ${mod.default.length} 题（替换旧 ${rewritten} 题，其余 ${kept.length} 题沿用）`,
      };
    }
    return { items: mod.default, source: "new" };
  }
  return { items: legacy.filter((q) => q.sec === sec), source: "legacy" };
}

const errors = [];
const perSection = {};

/** 浊音便归一：休んだら→休んたら、窓を開けて→窓を開けて（て形音便不影响判定） */
function devoice(text) {
  return String(text).replace(/だ/g, "た").replace(/で/g, "て").replace(/ど/g, "と");
}

/** 选项是否真的含有目标形式（允许动词音便、允许活用词尾变化） */
function containsForm(option, target) {
  if (option.includes(target)) return true;
  // 只有以「た／て」起头的目标才做浊音便归一，避免把「で」误判成「て」
  if (/^[たて]/.test(target) && devoice(option).includes(devoice(target))) return true;
  // 「られる」「そうだ」这类目标，选项中会以「られた」「そうです」等形式出现：退一步只看词干
  if (target.length >= 3 && option.includes(target.slice(0, -1))) return true;
  return false;
}

function normalize(item, sec) {
  const type = item.type;
  if (!TYPE_NAMES[type]) errors.push(`未知题型 ${type}：${JSON.stringify(item).slice(0, 80)}`);
  const options = (item.options ?? []).map((o) => String(o).trim());
  if (options.length < 2 || options.length > 4) errors.push(`选项数量 ${options.length}：${item.point} ${item.jp}`);
  if (new Set(options).size !== options.length) errors.push(`选项重复：${item.point} ${item.jp}`);
  if (!Number.isInteger(item.ans) || item.ans < 0 || item.ans >= options.length) {
    errors.push(`答案越界：${item.point} ${item.jp}`);
  }
  if (!item.explain || item.explain.length < 8) errors.push(`解析过短：${item.point} ${item.jp}`);
  if (!item.jp && type !== "form" && type !== "word") errors.push(`缺少例句：${item.point}`);
  if (String(item.stem ?? "").includes("「」")) errors.push(`题干目标词为空：${item.jp}`);
  if (!item.point) errors.push(`缺少考点标签：${item.jp}`);

  // same 题必须四项都含目标词，否则「同用法」不成立
  if (type === "same") {
    const m = String(item.stem).match(/「([^」]+)」/);
    if (!m) errors.push(`同用法题题干没有目标词：${item.stem}`);
    else {
      // れる・られる 这类题四个选项是不同动词，只能约定一个共同片段（「れ」）来校验
      const target = String(item.target || m[1]);
      options.forEach((o, i) => {
        if (!containsForm(o, target)) errors.push(`同用法题第 ${i + 1} 项不含「${target}」：${item.jp}`);
      });
    }
  }
  return {
    sec,
    type,
    point: String(item.point ?? "").trim(),
    stem: String(item.stem ?? "").trim(),
    jp: String(item.jp ?? "").trim(),
    cn: String(item.cn ?? "").trim(),
    options,
    ans: item.ans,
    explain: String(item.explain ?? "").trim(),
    src: String(item.src ?? "改编"),
    ...(item.target ? { target: String(item.target) } : {}),
  };
}

const seen = new Set();
const all = [];
for (const sec of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
  const { items, source } = await loadSection(sec);
  const list = [];
  for (const raw of items) {
    const q = raw.sec ? raw : normalize(raw, sec);
    if (q.sec !== sec) q.sec = sec;
    if (q.id) {
      if (seen.has(q.id)) errors.push(`id 重复：${q.id}`);
      seen.add(q.id);
    }
    list.push(q);
  }
  perSection[sec] = { count: list.length, source };
  all.push(...list);
}

// 统一重排 id、补全展示字段
const output = all.map((q, i) => {
  const id = `q${String(i + 1).padStart(3, "0")}`;
  const jpPlain = q.jp.replace(/〖|〗/g, "");
  return {
    sec: q.sec,
    type: q.type,
    point: q.point,
    stem: q.stem,
    jp: q.jp,
    cn: q.cn,
    options: q.options,
    ans: q.ans,
    ans_text: q.options[q.ans],
    explain: q.explain,
    src: q.src,
    ...(q.target ? { target: q.target } : {}),
    full: q.full != null && q.full !== "" ? q.full : jpPlain,
    id,
    sec_name: SEC_NAMES[q.sec],
    type_name: q.type_name || TYPE_NAMES[q.type],
  };
});

// 重复度检查
//   硬重复：例句与完整句都相同（同一道题被写了两遍）→ 直接判失败
//   软重复：例句相同但挖空/答案不同（看着像重复，且可能没有唯一解）→ 只提示
const stemMap = new Map();
const hard = [];
for (const q of output) {
  const stem = String(q.jp || "").replace(/[\s　]/g, "");
  const full = String(q.full || "").replace(/[\s　]/g, "");
  if (stem.length < 6) continue;
  const key = `${q.sec}|${q.point}|${q.type}|${stem}`;
  const bucket = stemMap.get(key) ?? [];
  bucket.push(q);
  stemMap.set(key, bucket);
  if (stem === full) hard.push(key);
}
const dups = [];
for (const [key, list] of stemMap.entries()) {
  if (list.length < 2) continue;
  const allSame = list.every((q) => q.full === list[0].full && q.ans_text === list[0].ans_text);
  if (allSame) errors.push(`同考点同题型重复题目 ×${list.length}：${key}`);
  else dups.push([key, list]);
}

console.log("=== 分节 ===");
for (const [sec, info] of Object.entries(perSection)) {
  console.log(`第${sec}节  ${String(info.count).padStart(4)} 题  (${info.source})`);
}
console.log(`合计 ${output.length} 题`);
const typeCount = {};
for (const q of output) typeCount[q.type] = (typeCount[q.type] ?? 0) + 1;
console.log("题型：", typeCount);

if (dups.length) {
  console.log(`\n待复核：同例句不同挖空 ${dups.length} 组（可能没有唯一解）`);
  for (const [key, list] of dups.slice(0, 15)) {
    console.log(`  ×${list.length}  ${key}`);
    for (const q of list) console.log(`      ${q.id}  答案：${q.ans_text}  选项：${q.options.join(" / ")}`);
  }
}

if (errors.length) {
  console.error(`\n校验失败 ${errors.length} 项：`);
  for (const e of errors.slice(0, 40)) console.error("  - " + e);
  process.exit(1);
}

console.log("\n校验通过：结构、选项、答案、同用法题的选项包含性均无问题。");
if (!CHECK_ONLY) {
  writeFileSync(QBANK, JSON.stringify(output, null, 2) + "\n", "utf8");
  console.log(`已写入 ${QBANK}`);
}
