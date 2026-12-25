/**
 * 导入外部 harness 的判读结果：校验 → 合并 → 写 data/point-analyses.json。
 *
 * 用法：
 *   node scripts/point-analyses/import.mjs
 *   node scripts/point-analyses/import.mjs --dir=point-analysis-task-a,point-analysis-task-b,point-analysis-task-c
 *   node scripts/point-analyses/import.mjs --dir=D:/tmp/task --out=D:/tmp/analyses.json
 *   node scripts/point-analyses/import.mjs --harness=qwen-office
 *
 * 支持多目录：题面层、正文层可以分批产出，最终按键合并到同一个文件。
 * 原则：只校验、不修补。非法条目单独列出并跳过；有缺失或非法项时退出码为 1。
 */

import { createHash } from "node:crypto";
import { readFile, readdir, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";

const projectRoot = new URL("../../", import.meta.url);

const LIMITS = { label: 20, meaning: 30, reason: 60 };


function parseArgs(argv) {
  const options = { dir: null, out: null, harness: "external" };
  for (const arg of argv) {
    if (arg.startsWith("--dir=")) options.dir = arg.slice("--dir=".length);
    else if (arg.startsWith("--out=")) options.out = arg.slice("--out=".length);
    else if (arg.startsWith("--harness=")) options.harness = arg.slice("--harness=".length);
    else throw new Error(`未知参数：${arg}`);
  }
  return options;
}


const sha1 = (text) => createHash("sha1").update(String(text)).digest("hex");
const charLen = (text) => Array.from(String(text ?? "")).length;
const analysisKey = (itemId, slot, slotText) => `${itemId}|${slot}|${sha1(slotText).slice(0, 8)}`;
const usageFingerprint = (keys) => sha1(keys.join(",")).slice(0, 12);


async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}


/** 导入单个任务包目录，结果累加进 acc */
async function importDir(dir, acc) {
  const index = await readJson(join(dir, "index.json"));
  let resultFiles = [];
  try {
    resultFiles = (await readdir(join(dir, "results"))).filter((name) => name.endsWith(".json")).sort();
  } catch {
    resultFiles = [];
  }

  const knownBatches = new Set(index.batches.map((b) => b.batch));
  const report = {
    dir,
    batches: index.batches.length,
    resultFiles: resultFiles.length,
    importedItems: 0,
    expectedSlots: 0,
    importedSlots: 0,
  };

  for (const meta of index.batches) {
    const batch = await readJson(join(dir, "batches", `${meta.batch}.json`));
    const usageKeys = batch.point ? batch.point.usages.map((u) => String(u.key)) : [];
    const fileName = `${meta.batch}.json`;

    let result = null;
    if (!resultFiles.includes(fileName)) {
      acc.problems.push({ dir, batch: meta.batch, type: "missing-result", message: `缺少 ${fileName}` });
    } else {
      try {
        result = await readJson(join(dir, "results", fileName));
      } catch (error) {
        acc.problems.push({ dir, batch: meta.batch, type: "bad-json", message: error instanceof Error ? error.message : String(error) });
      }
    }

    const byId = new Map();
    if (result) {
      if (result.batch !== meta.batch) {
        acc.problems.push({ dir, batch: meta.batch, type: "batch-mismatch", message: `结果里的 batch 为 ${result.batch}` });
      }
      for (const entry of Array.isArray(result.results) ? result.results : []) {
        byId.set(String(entry.id), entry);
      }
    }

    for (const item of batch.items) {
      const expected = item.slots.map((s) => s.id);
      report.expectedSlots += expected.length;
      const entry = byId.get(item.id);
      if (!entry) {
        acc.problems.push({ dir, batch: meta.batch, type: "missing-item", message: `缺少条目 ${item.id}` });
        continue;
      }
      const bySlot = new Map();
      for (const judgment of Array.isArray(entry.judgments) ? entry.judgments : []) {
        bySlot.set(String(judgment.slot), judgment);
      }

      for (const slotId of expected) {
        const slot = item.slots.find((s) => s.id === slotId);
        const judgment = bySlot.get(slotId);
        if (!judgment) {
          acc.problems.push({ dir, batch: meta.batch, type: "missing-slot", message: `${item.id} 缺 ${slotId}` });
          continue;
        }

        const label = String(judgment.label ?? "").trim();
        const meaning = String(judgment.meaning ?? "").trim();
        const reason = String(judgment.reason ?? "").trim();
        const confidence = Number(judgment.confidence);
        const usage = judgment.usage == null ? null : String(judgment.usage);

        if (!label || charLen(label) > LIMITS.label) {
          acc.problems.push({ dir, batch: meta.batch, type: "bad-label", message: `${item.id} ${slotId} label 为空或超 ${LIMITS.label} 字` });
          continue;
        }
        if (!meaning || charLen(meaning) > LIMITS.meaning) {
          acc.problems.push({ dir, batch: meta.batch, type: "bad-meaning", message: `${item.id} ${slotId} meaning 为空或超 ${LIMITS.meaning} 字` });
          continue;
        }
        if (!reason || charLen(reason) > LIMITS.reason) {
          acc.problems.push({ dir, batch: meta.batch, type: "bad-reason", message: `${item.id} ${slotId} reason 为空或超 ${LIMITS.reason} 字` });
          continue;
        }
        if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
          acc.problems.push({ dir, batch: meta.batch, type: "bad-confidence", message: `${item.id} ${slotId} confidence 非法` });
          continue;
        }
        if (batch.free) {
          if (usage !== null) {
            acc.problems.push({ dir, batch: meta.batch, type: "bad-usage", message: `${item.id} ${slotId} 手册外条目 usage 必须为 null` });
            continue;
          }
        } else if (usage === null || !(usageKeys.includes(usage) || usage === "other")) {
          acc.problems.push({ dir, batch: meta.batch, type: "bad-usage", message: `${item.id} ${slotId} usage=${usage} 不在允许集合` });
          continue;
        }

        const payload = { usage, label, meaning, reason, confidence: Math.round(confidence * 100) / 100 };
        const key = analysisKey(item.id, slotId, slot?.text ?? "");

        if (batch.free) {
          acc.free[key] = payload;
        } else {
          const pointId = batch.point.id;
          const fingerprint = usageFingerprint(usageKeys);
          if (!acc.points[pointId]) {
            acc.points[pointId] = { usageKeys, usageFingerprint: fingerprint, items: {} };
          } else if (acc.points[pointId].usageFingerprint !== fingerprint) {
            acc.problems.push({ dir, batch: meta.batch, type: "usage-mismatch", message: `${pointId} 的用法集合与其它任务包不一致` });
            continue;
          }
          acc.points[pointId].items[key] = payload;
        }
        report.importedSlots += 1;
        acc.importedSlots += 1;
      }
      report.importedItems += 1;
      acc.importedItems += 1;
    }
  }

  const unknown = resultFiles
    .map((name) => name.replace(/\.json$/, ""))
    .filter((id) => !knownBatches.has(id));
  for (const id of unknown) {
    acc.problems.push({ dir, batch: id, type: "unknown-result", message: "results 里有 index 未登记的批次" });
  }

  acc.expectedSlots += report.expectedSlots;
  acc.dirs.push(report);
}


async function main() {
  const options = parseArgs(process.argv.slice(2));
  const dirArg = options.dir ?? fileURLToPath(new URL("point-analysis-task/", projectRoot));
  const dirs = dirArg.split(",").map((s) => s.trim()).filter(Boolean).map((d) => resolve(d));
  const outFile = options.out ? resolve(options.out) : fileURLToPath(new URL("data/point-analyses.json", projectRoot));

  const acc = {
    points: {},
    free: {},
    problems: [],
    dirs: [],
    importedItems: 0,
    importedSlots: 0,
    expectedSlots: 0,
  };

  let corpusHash = "";
  for (const dir of dirs) {
    const index = await readJson(join(dir, "index.json"));
    if (!corpusHash) corpusHash = index.corpusHash ?? "";
    else if (corpusHash !== (index.corpusHash ?? "")) {
      acc.problems.push({ dir, batch: "-", type: "corpus-mismatch", message: "任务包的语料指纹与其它包不一致" });
    }
    await importDir(dir, acc);
  }

  const payload = {
    version: 1,
    promptVersion: 1,
    harness: options.harness,
    generatedAt: new Date().toISOString(),
    corpusHash,
    points: acc.points,
    free: acc.free,
  };

  await writeFile(`${outFile}.tmp`, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  await rename(`${outFile}.tmp`, outFile);

  const report = {
    outFile,
    dirs: acc.dirs.map((d) => ({ dir: d.dir, batches: d.batches, resultFiles: d.resultFiles, items: d.importedItems, slots: d.importedSlots })),
    importedItems: acc.importedItems,
    expectedSlots: acc.expectedSlots,
    importedSlots: acc.importedSlots,
    coverage: acc.expectedSlots === 0 ? 0 : Math.round((acc.importedSlots / acc.expectedSlots) * 1000) / 1000,
    problems: acc.problems.length,
  };
  console.log(JSON.stringify(report, null, 2));
  if (acc.problems.length > 0) {
    for (const problem of acc.problems.slice(0, 50)) {
      console.error(`[${problem.type}] ${problem.batch} ${problem.message} (${problem.dir})`);
    }
    if (acc.problems.length > 50) console.error(`…另有 ${acc.problems.length - 50} 条问题`);
    process.exitCode = 1;
  }
}


main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
