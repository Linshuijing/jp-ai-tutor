/**
 * 导出「考点用法判读」任务包：把批次数据、提示词、schema 写成可直接交给外部 harness 的目录。
 *
 * 用法：
 *   node scripts/point-analyses/export.mjs
 *   node scripts/point-analyses/export.mjs --sample=20
 *   node scripts/point-analyses/export.mjs --out=D:/tmp/task --dry-run
 *
 * 设计：仓库不调用模型。导出只做确定性切分；判读由外部按 TASK.md 完成，再由 import.mjs 校验合并。
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";

import { buildPointIndex, indexUsageQuestions, normalizePointData } from "../../shared/point-index.mjs";
import { blankItem, bodyItem, freeItem, usageItem } from "../../shared/point-items.mjs";
import { corpusFingerprint } from "../../shared/point-analysis.mjs";

const projectRoot = new URL("../../", import.meta.url);

const MAX_ITEMS_PER_BATCH = 8;
const MAX_SLOTS_PER_BATCH = 32;
const PROMPT_VERSION = 1;

const PRIORITY = { usage: 0, free: 1, blank: 2, body: 3 };


function parseArgs(argv) {
  const options = { out: null, sample: 0, dryRun: false, categories: null, sections: null };
  for (const arg of argv) {
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg.startsWith("--out=")) options.out = arg.slice("--out=".length);
    else if (arg.startsWith("--sample=")) options.sample = Number(arg.slice("--sample=".length)) || 0;
    else if (arg.startsWith("--categories=")) options.categories = arg.slice("--categories=".length).split(",").filter(Boolean);
    else if (arg.startsWith("--sections=")) options.sections = arg.slice("--sections=".length).split(",").filter(Boolean);
    else throw new Error(`未知参数：${arg}`);
  }
  return options;
}


async function loadJson(url) {
  return JSON.parse(await readFile(url, "utf8"));
}



/**
 * 汇总单据：按优先级排列，并记录分组键（考点 + 类型），便于按批打包。
 */
function collectItems(articles, data) {
  const index = buildPointIndex(articles, data, { maxHits: Number.MAX_SAFE_INTEGER });
  const { byPoint: usageByPoint, free } = indexUsageQuestions(articles, data);
  const rows = [];

  for (const point of data.points) {
    const stat = index.byId[point.id];
    if (!stat) continue;
    for (const hit of stat.hits) {
      if (hit.kind === "usage") {
        rows.push({ category: "usage", section: hit.section, groupKey: `${point.id}:usage`, point, item: usageItem(hit, point) });
      } else if (hit.kind === "blank") {
        rows.push({ category: "blank", section: hit.section, groupKey: `${point.id}:blank`, point, item: blankItem(hit, point) });
      } else {
        rows.push({ category: "body", section: hit.section, groupKey: `${point.id}:body`, point, item: bodyItem(hit, point) });
      }
    }
  }

  for (const ref of free) {
    rows.push({ category: "free", section: ref.section, groupKey: "__free__:usage", point: null, item: freeItem(ref) });
  }

  rows.sort((a, b) => PRIORITY[a.category] - PRIORITY[b.category]);
  return rows;
}


/** 分层抽样：样本里必须同时出现辨析题、手册外、空位题与正文 */
function takeSample(rows, total) {
  if (!total) return rows;
  const quota = {
    usage: Math.max(1, Math.round(total * 0.4)),
    free: Math.max(1, Math.round(total * 0.2)),
    blank: Math.max(1, Math.round(total * 0.2)),
    body: Math.max(1, Math.round(total * 0.2)),
  };
  const used = { usage: 0, free: 0, blank: 0, body: 0 };
  const picked = [];
  for (const row of rows) {
    if (used[row.category] >= quota[row.category]) continue;
    used[row.category] += 1;
    picked.push(row);
    if (picked.length >= total) break;
  }
  return picked;
}


function chunkGroup(group, point) {
  const batches = [];
  let current = [];
  let slots = 0;
  for (const row of group) {
    const slotCount = row.item.slots.length;
    if (current.length > 0 && (current.length >= MAX_ITEMS_PER_BATCH || slots + slotCount > MAX_SLOTS_PER_BATCH)) {
      batches.push(current);
      current = [];
      slots = 0;
    }
    current.push(row);
    slots += slotCount;
  }
  if (current.length > 0) batches.push(current);
  return batches.map((rows) => ({
    point,
    free: point === null,
    items: rows.map((r) => r.item),
  }));
}


function groupRows(rows) {
  const order = [];
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.groupKey)) {
      groups.set(row.groupKey, { point: row.point, rows: [] });
      order.push(row.groupKey);
    }
    groups.get(row.groupKey).rows.push(row);
  }
  return order.map((key) => groups.get(key));
}


function pointPayload(point) {
  if (!point) return null;
  return {
    id: point.id,
    name: point.name,
    summary: point.summary,
    usages: point.usages.map((u) => ({
      key: u.key,
      label: u.label,
      note: u.note,
      examples: u.examples,
    })),
  };
}


function renderTaskTemplate(template, values) {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => (key in values ? String(values[key]) : match));
}


async function main() {
  const options = parseArgs(process.argv.slice(2));
  const data = normalizePointData(await loadJson(new URL("data/points.json", projectRoot)));
  const articles = await loadJson(new URL("data/articles.json", projectRoot));

  let rows = collectItems(articles, data);
  if (options.categories) rows = rows.filter((row) => options.categories.includes(row.category));
  if (options.sections) rows = rows.filter((row) => options.sections.includes(row.section));
  const selected = takeSample(rows, options.sample);
  const groups = groupRows(selected);

  const batches = [];
  for (const group of groups) {
    for (const batch of chunkGroup(group.rows, group.point)) {
      batches.push({ ...batch, id: `b${String(batches.length + 1).padStart(4, "0")}` });
    }
  }

  const itemCount = batches.reduce((n, b) => n + b.items.length, 0);
  const slotCount = batches.reduce((n, b) => n + b.items.reduce((m, i) => m + i.slots.length, 0), 0);
  const corpusHash = corpusFingerprint(articles);

  const tally = (list) =>
    list.reduce((acc, row) => {
      acc[row.category] = (acc[row.category] ?? 0) + 1;
      return acc;
    }, {});

  const summary = {
    batches: batches.length,
    items: itemCount,
    slots: slotCount,
    byCategory: tally(selected),
    corpusByCategory: tally(rows),
  };

  if (options.dryRun) {
    console.log(JSON.stringify({ ...summary, sample: options.sample || null }, null, 2));
    return;
  }

  const outDir = options.out ? resolve(options.out) : fileURLToPath(new URL("point-analysis-task/", projectRoot));
  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, "batches"), { recursive: true });
  await mkdir(join(outDir, "results"), { recursive: true });

  const template = await readFile(new URL("scripts/point-analyses/TASK.template.md", projectRoot), "utf8");
  const task = renderTaskTemplate(template, {
    GENERATED_AT: new Date().toISOString(),
    BATCH_COUNT: batches.length,
    ITEM_COUNT: itemCount,
    SLOT_COUNT: slotCount,
    CORPUS_HASH: corpusHash,
  });

  const index = {
    version: 1,
    promptVersion: PROMPT_VERSION,
    generatedAt: new Date().toISOString(),
    corpusHash,
    sample: options.sample || null,
    filters: { categories: options.categories, sections: options.sections },
    totals: summary,
    batches: batches.map((b) => ({
      batch: b.id,
      pointId: b.point?.id ?? null,
      free: b.free,
      items: b.items.length,
      slots: b.items.reduce((n, i) => n + i.slots.length, 0),
      types: [...new Set(b.items.map((i) => i.type))],
    })),
  };

  const schema = {
    batch: "b0001",
    results: [
      {
        id: "203-2011-cloze-01|usage|q13",
        judgments: [
          {
            slot: "passage",
            usage: "2",
            label: "大约",
            meaning: "大约、上下",
            reason: "「二十種類ほど」接数量，表约数",
            confidence: 0.9,
          },
        ],
      },
    ],
  };

  const writes = [
    writeFile(join(outDir, "TASK.md"), `${task}\n`, "utf8"),
    writeFile(join(outDir, "index.json"), `${JSON.stringify(index, null, 2)}\n`, "utf8"),
    writeFile(join(outDir, "points.json"), `${JSON.stringify(data.points, null, 2)}\n`, "utf8"),
    writeFile(join(outDir, "schema.example.json"), `${JSON.stringify(schema, null, 2)}\n`, "utf8"),
  ];
  for (const batch of batches) {
    const payload = { batch: batch.id, point: pointPayload(batch.point), free: batch.free, items: batch.items };
    writes.push(
      writeFile(join(outDir, "batches", `${batch.id}.json`), `${JSON.stringify(payload, null, 2)}\n`, "utf8"),
    );
  }
  await Promise.all(writes);

  console.log(
    JSON.stringify(
      { outDir, ...summary, corpusHash, sample: options.sample || null },
      null,
      2,
    ),
  );
}


main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
