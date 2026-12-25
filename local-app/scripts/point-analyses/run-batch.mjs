/**
 * 单批跑批器：按 TASK.md 的同一套规则调用模型，补齐某一批缺失的判读结果。
 *
 * 用法：
 *   node scripts/point-analyses/run-batch.mjs --dir=point-analysis-task-c --batch=b0238
 *   node scripts/point-analyses/run-batch.mjs --dir=... --batch=b0238 --force
 *
 * 定位：这是任务包的「兜底 harness」，只用于补批或小批量重跑；全量仍建议走外部 harness。
 * 产物与外部 harness 完全一致（results/<batch>.json），可直接被 import.mjs 校验合并。
 */

import { readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";

const projectRoot = new URL("../../", import.meta.url);

const LIMITS = { label: 20, meaning: 30, reason: 60 };
const TIMEOUT_MS = 90_000;

const SYSTEM_PROMPT = `你是考研日语 203 的语法判读员。给定一个考点及其用法清单，判断每个槽位里该形式实际使用的是哪一种用法。

规则：
1. usage 只能取给定用法清单里的 key，取不到就填 "other"（表示字面命中但不属于该考点任何用法）；批次标注 free=true 时 usage 固定为 null。
2. label 为用法名，≤20 字；绑定手册用法时直接照抄该用法的 label（含括号注释），不要自行改写。
3. meaning 为该形式在此处的中文意思，≤30 字，不要翻译整句。
4. reason 为判断依据，≤60 字，指出接续或句法线索，不要复述原句。
5. confidence 为 0—1 的小数，拿不准就 ≤0.5。
6. 只解释语法功能：不回答选哪个选项、不评价选项对错、不给正确答案。
7. 辨析题（type=usage）的四个选项要尽量区分开；同一用法可以重复，但 reason 必须说明差别。
8. 只输出 JSON：{"results":[{"id":"...","judgments":[{"slot":"passage","usage":"2","label":"…","meaning":"…","reason":"…","confidence":0.8}]}]}，id 与输入逐字一致，槽位不多不少。`;


function parseArgs(argv) {
  const options = { dir: null, batch: null, force: false };
  for (const arg of argv) {
    if (arg.startsWith("--dir=")) options.dir = arg.slice("--dir=".length);
    else if (arg.startsWith("--batch=")) options.batch = arg.slice("--batch=".length);
    else if (arg === "--force") options.force = true;
    else throw new Error(`未知参数：${arg}`);
  }
  if (!options.dir || !options.batch) throw new Error("必须提供 --dir 与 --batch");
  return options;
}


function modelConfig() {
  const apiUrl = process.env.MODEL_API_URL;
  const model = process.env.MODEL_NAME;
  const apiKey = process.env.MODEL_API_KEY;
  if (!apiUrl || !model || !apiKey) throw new Error("缺少 MODEL_API_URL / MODEL_NAME / MODEL_API_KEY，无法调用模型");
  return { apiUrl, model, apiKey };
}


const charLen = (text) => Array.from(String(text ?? "")).length;


async function callModel(cfg, payload, feedback) {
  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: JSON.stringify(payload) },
  ];
  if (feedback) {
    messages.push({ role: "user", content: `上一次输出有以下问题，请修正后重新输出完整 JSON：${feedback}` });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(cfg.apiUrl, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: 0.2,
        stream: false,
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`模型接口返回 ${response.status}`);
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error("模型没有返回内容");
    const cleaned = String(content).replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
    return JSON.parse(cleaned);
  } finally {
    clearTimeout(timer);
  }
}


function validate(batch, raw) {
  const problems = [];
  const results = Array.isArray(raw?.results) ? raw.results : [];
  const byId = new Map(results.map((entry) => [String(entry?.id), entry]));
  const usageKeys = batch.point ? batch.point.usages.map((u) => String(u.key)) : [];
  const output = [];

  for (const item of batch.items) {
    const entry = byId.get(item.id);
    if (!entry) {
      problems.push(`缺少条目 ${item.id}`);
      continue;
    }
    const bySlot = new Map((Array.isArray(entry.judgments) ? entry.judgments : []).map((j) => [String(j?.slot), j]));
    const judgments = [];

    for (const slot of item.slots) {
      const judgment = bySlot.get(slot.id);
      if (!judgment) {
        problems.push(`${item.id} 缺槽位 ${slot.id}`);
        continue;
      }
      const label = String(judgment.label ?? "").trim();
      const meaning = String(judgment.meaning ?? "").trim();
      const reason = String(judgment.reason ?? "").trim();
      const confidence = Number(judgment.confidence);
      const usage = judgment.usage == null ? null : String(judgment.usage);

      if (!label || charLen(label) > LIMITS.label) problems.push(`${item.id} ${slot.id} label 非法`);
      if (!meaning || charLen(meaning) > LIMITS.meaning) problems.push(`${item.id} ${slot.id} meaning 非法`);
      if (!reason || charLen(reason) > LIMITS.reason) problems.push(`${item.id} ${slot.id} reason 非法`);
      if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) problems.push(`${item.id} ${slot.id} confidence 非法`);
      if (batch.free) {
        if (usage !== null) problems.push(`${item.id} ${slot.id} 手册外条目 usage 必须为 null`);
      } else if (usage === null || !(usageKeys.includes(usage) || usage === "other")) {
        problems.push(`${item.id} ${slot.id} usage=${usage} 不在允许集合`);
      }

      judgments.push({
        slot: slot.id,
        usage,
        label,
        meaning,
        reason,
        confidence: Math.round(confidence * 100) / 100,
      });
    }
    output.push({ id: item.id, judgments });
  }

  return { problems, results: output };
}


async function main() {
  const options = parseArgs(process.argv.slice(2));
  const dir = resolve(options.dir);
  const cfg = modelConfig();

  const batch = JSON.parse(await readFile(join(dir, "batches", `${options.batch}.json`), "utf8"));
  const payload = {
    point: batch.point,
    free: Boolean(batch.free),
    items: batch.items.map((item) => ({
      id: item.id,
      type: item.type,
      target: item.target,
      stem: item.stem,
      sentence: item.sentence,
      blank: item.blank,
      options: item.options,
      slots: item.slots,
    })),
  };

  let lastProblems = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const raw = await callModel(cfg, payload, attempt > 1 ? lastProblems.join("；") : "");
    const checked = validate(batch, raw);
    if (checked.problems.length === 0) {
      const out = { batch: options.batch, results: checked.results };
      const target = join(dir, "results", `${options.batch}.json`);
      await writeFile(`${target}.tmp`, `${JSON.stringify(out, null, 2)}\n`, "utf8");
      await rename(`${target}.tmp`, target);
      const slots = checked.results.reduce((n, r) => n + r.judgments.length, 0);
      console.log(JSON.stringify({ dir, batch: options.batch, items: checked.results.length, slots, attempts: attempt }, null, 2));
      return;
    }
    lastProblems = checked.problems;
  }

  throw new Error(`判读结果校验失败：${lastProblems.slice(0, 5).join("；")}`);
}


process.loadEnvFile?.(fileURLToPath(new URL(".env", projectRoot)));

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
