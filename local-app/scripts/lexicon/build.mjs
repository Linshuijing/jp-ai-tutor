/**
 * 离线词表构建（划词翻译的数据源）
 *
 * 流程：
 *   1. kuromoji（构建期 devDependency）对 2011—2026 真题正文与题目做形态素分析，
 *      拿到 表层形 / 辞书形 / 读音 / 词性 —— 分词与活用的权威来源。
 *   2. 只把「辞书形」交给模型补中文释义（读音缺失时顺带补读音）。
 *   3. 落盘 data/lexicon.json：辞书形 → {读音, 词性, 释义, 活用形列表}。
 *
 * 运行时前端只做「最长匹配查表」，零网络、零模型调用。
 *
 * 用法：
 *   npm run lexicon                      # 全量构建（可断点续跑）
 *   npm run lexicon -- --limit=200       # 只跑前 200 个辞书形，用于试样
 *   npm run lexicon -- --force           # 忽略缓存重新请求
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import kuromoji from "kuromoji";
import { compoundVerbCandidate } from "../../shared/compound-verbs.mjs";

const projectRoot = new URL("../../", import.meta.url);
const cacheDir = new URL("./out/", import.meta.url);
const lexiconPath = new URL("data/lexicon.json", projectRoot);

try {
  process.loadEnvFile?.(fileURLToPath(new URL(".env", projectRoot)));
} catch {
  // 没有 .env 时忽略
}

// ---------------------------------------------------------------------------
// 参数
// ---------------------------------------------------------------------------

const args = new Map();
for (const raw of process.argv.slice(2)) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(raw);
  if (m) args.set(m[1], m[2] ?? "true");
}

const FROM_YEAR = Number(args.get("from") ?? 2009);
const TO_YEAR = Number(args.get("to") ?? 2026);
const CHUNK_SIZE = Number(args.get("chunk") ?? 100);
const CONCURRENCY = Number(args.get("concurrency") ?? 3);
const LIMIT = args.has("limit") ? Number(args.get("limit")) : Infinity;
const FORCE = args.get("force") === "true";

const cfg = {
  apiUrl: process.env.MODEL_API_URL,
  model: process.env.MODEL_NAME,
  apiKey: process.env.MODEL_API_KEY,
  timeoutMs: Number(process.env.MODEL_TIMEOUT_MS) > 0 ? Number(process.env.MODEL_TIMEOUT_MS) : 180000,
};
if (!cfg.apiUrl || !cfg.model || !cfg.apiKey) {
  console.error("缺少 MODEL_API_URL / MODEL_NAME / MODEL_API_KEY（.env 或环境变量）");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 形态素分析
// ---------------------------------------------------------------------------

const HAS_JA = /[\u3040-\u30ff\u4e00-\u9fff]/;
const KATA_TO_HIRA = (text) => text.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** kuromoji 词性 → 应用内沿用的日语词性标签 */
function mapPos(token) {
  const { pos, pos_detail_1: detail } = token;
  if (pos === "記号") return null;
  if (pos === "名詞") return detail === "代名詞" ? "代名詞" : "名詞";
  if (pos === "接頭詞") return "接頭辞";
  if (pos === "接尾") return "接尾辞";
  if (pos === "フィラー") return "感動詞";
  if (["動詞", "形容詞", "形容動詞", "副詞", "連体詞", "接続詞", "助詞", "助動詞", "感動詞"].includes(pos)) {
    return pos;
  }
  return "その他";
}

function buildTokenizer() {
  const dicPath = fileURLToPath(new URL("node_modules/kuromoji/dict", projectRoot));
  return new Promise((resolve, reject) => {
    kuromoji.builder({ dicPath }).build((error, tokenizer) => (error ? reject(error) : resolve(tokenizer)));
  });
}

async function loadCorpus() {
  const data = JSON.parse(await readFile(new URL("data/articles.json", projectRoot), "utf8"));
  const articles = (data.articles ?? data).filter(
    (a) => !a.isDemo && Number(a.year) >= FROM_YEAR && Number(a.year) <= TO_YEAR,
  );
  const texts = [];
  for (const a of articles) {
    texts.push(...(a.paragraphs ?? []));
    for (const q of [...(a.readingQuestions ?? []), ...(a.clozeQuestions ?? [])]) {
      texts.push(q.stem, ...(q.options ?? []));
    }
  }
  return { articles, texts };
}

/**
 * 语料 → 辞书形词条（含表层活用形）
 * @returns {Map<string, {p:string, direct:Map<string,number>, forms:Set<string>, freq:number}>}
 */
function analyze(tokenizer, texts) {
  const lemmas = new Map();
  for (const text of texts) {
    for (const token of tokenizer.tokenize(text)) {
      const surface = token.surface_form;
      if (!surface || !HAS_JA.test(surface)) continue;
      const pos = mapPos(token);
      if (!pos) continue;
      const base = token.basic_form && token.basic_form !== "*" ? token.basic_form : surface;
      if (!HAS_JA.test(base)) continue;

      let entry = lemmas.get(base);
      if (!entry) {
        entry = { p: pos, direct: new Map(), forms: new Set(), freq: 0 };
        lemmas.set(base, entry);
      }
      entry.freq += 1;
      if (surface !== base) entry.forms.add(surface);
      // kuromoji 的 reading 是「表层」读音：只有表层＝辞书形时，才是辞书形读音
      const reading = token.reading && token.reading !== "*" ? KATA_TO_HIRA(token.reading) : "";
      if (surface === base && reading) entry.direct.set(reading, (entry.direct.get(reading) ?? 0) + 1);
    }
  }
  return lemmas;
}

/**
 * 收集被分词器切开的纯汉字串（复合词候选）。
 * 例：画法 → 画 + 法、日常生活 → 日常 + 生活。
 * 这些常见于专有名词与汉语复合词，分词词典不收，直接按字拆开会丢失原义。
 */
function collectCompounds(tokenizer, texts) {
  const KANJI = /^[\u4e00-\u9fff々〆]+$/;
  const found = new Map();
  for (const text of texts) {
    const tokens = tokenizer.tokenize(text);
    let i = 0;
    while (i < tokens.length) {
      if (!KANJI.test(tokens[i].surface_form)) {
        i += 1;
        continue;
      }
      let j = i;
      let joined = tokens[i].surface_form;
      while (
        j + 1 < tokens.length &&
        KANJI.test(tokens[j + 1].surface_form) &&
        tokens[j].word_position + tokens[j].surface_form.length === tokens[j + 1].word_position
      ) {
        j += 1;
        joined += tokens[j].surface_form;
      }
      if (j > i && joined.length <= 8) found.set(joined, (found.get(joined) ?? 0) + 1);
      i = j + 1;
    }
  }
  return [...found.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))
    .map(([word, count]) => ({ word, count }));
}


/**
 * 收集复合动词候选：相邻 token 为「动词连用形 + 动词」（规则见 shared/compound-verbs.mjs）。
 * 例：書き（書く・連用形）+ 連ねる → 書き連ねる；見（見る）+ まわす → 見まわす。
 * 是否真的是固定复合动词、读音与释义如何，交给模型判定。
 */
function collectCompoundVerbs(tokenizer, texts) {
  const found = new Map();
  for (const text of texts) {
    const tokens = tokenizer.tokenize(text);
    for (let i = 0; i < tokens.length - 1; i += 1) {
      const candidate = compoundVerbCandidate(tokens[i], tokens[i + 1]);
      if (!candidate) continue;
      let item = found.get(candidate.base);
      if (!item) {
        item = { word: candidate.base, count: 0, forms: new Set(), context: "" };
        found.set(candidate.base, item);
      }
      item.count += 1;
      item.forms.add(candidate.surface);
      if (!item.context) {
        const from = Math.max(0, i - 6);
        item.context = tokens
          .slice(from, i + 4)
          .map((token) => token.surface_form)
          .join("");
      }
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count || a.word.localeCompare(b.word, "ja"));
}


// ---------------------------------------------------------------------------
// 模型：只补中文释义（读音缺失时顺带补读音）
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = [
  "你是面向中文母语者的日语词典编纂者，服务对象是备考考研日语 203 的中国学生。",
  "输入是日语辞书形（动词、形容词均为基本形）。为每个词编写简明词条。",
  "严格规则：",
  "1. w 必须与输入逐字符一致，不增不减，输出顺序与输入完全一致。",
  "2. z 是纯中文释义：名词给词义；动词给「…」式释义；助词、助动词给一句话语法功能。不超过 18 个汉字，不得出现日文词性名、不得出现假名、不加例句、不加句末标点。",
  "3. r 是该辞书形的平假名读音；片假名词写片假名；纯假名词原样返回；不确定时给空字符串。",
  "4. 只输出 JSON：{\"items\":[{\"w\":\"…\",\"r\":\"…\",\"z\":\"…\"}]}，不要输出解释文字。",
].join("\n");

const COMPOUND_PROMPT = [
  "你是面向中文母语者的日语词典编纂者。",
  "下面是从考研日语真题中切出的**连续汉字串**（2—8 字）：分词器常把复合词切开（例：画法 → 画 + 法），需要你判断哪些应作为一个词收录。",
  "判定规则：",
  "1. 固定的复合词、术语、熟语（如 画法、日常生活、可能性、積極的）→ ok=true，给出整个词的平假名读音与中文释义。",
  "2. 只是两个独立词偶然相邻、整体没有独立词义（如 彼+女、山+川）→ ok=false，r 与 z 留空字符串。",
  "3. r 用平假名，写整个词的读音；z 为纯中文释义，不超过 18 个汉字，不得出现假名。",
  "4. p 只能取一个：名詞/代名詞/動詞/形容詞/形容動詞/副詞/連体詞/接続詞/助詞/助動詞/感動詞/接頭辞/接尾辞/連語/その他。",
  "5. 只输出 JSON：{\"items\":[{\"w\":\"…\",\"ok\":true,\"r\":\"…\",\"z\":\"…\",\"p\":\"名詞\"}]}，顺序与输入一致，w 逐字符一致。",
].join("\n");

const REPAIR_PROMPT = [
  "你是面向中文母语者的日语词典编纂者。",
  "输入是若干日语词形，它们现有的中文释义与词形完全相同（例：画法 → 画法），对中文母语者没有信息量。",
  "请为每个词写一条更有区分度的中文解释：说明它具体指什么，必要时点出与中文同形词的差别；不超过 20 个汉字；不得只重复词形本身；不得出现假名。",
  "只输出 JSON：{\"items\":[{\"w\":\"…\",\"z\":\"…\"}]}，顺序与输入一致，w 逐字符一致。",
].join("\n");

const COMPOUND_VERB_PROMPT = [
  "你是面向中文母语者的日语词典编纂者，熟悉日语「複合動詞」。",
  "输入是候选列表：w 为「前项动词连用形 + 后项动词基本形」拼出的候选辞书形；forms 为语料中实际出现的词形；ctx 为它出现的片段。",
  "判定规则：",
  "1. 前项与后项构成一个固定复合动词、整体有独立词义（例：書き連ねる、見まわす、生まれ育つ、言いかえる、守り通す）→ ok=true；lemma 给规范辞书形（如 移り住める → 移り住む），r 给整个词的平假名读音，z 给纯中文释义（动词用「…」式，不超过 18 个汉字，不得出现假名）。",
  "2. 只是两个独立动词先后出现、整体没有固定词义（例：繰り返し言う、繰り返し行う、繰り返し聞かす）→ ok=false。",
  "3. 补助动词/助动词组合（〜ている、〜てしまう、〜ておく、〜てみる、〜てくれる 等）、可能形或受身形被分词器切开（〜れる、〜られる、〜める）、口语缩约（〜ちゃう、〜じゃう）→ ok=false。",
  "4. 读音必须覆盖整个 lemma；释义不得重复词形本身。",
  "5. 只输出 JSON：{\"items\":[{\"w\":\"…\",\"ok\":true,\"lemma\":\"…\",\"r\":\"…\",\"z\":\"…\"}]}，顺序与输入一致，w 逐字符一致。",
].join("\n");

class ModelError extends Error {}


async function postModel(systemPrompt, userContent) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const res = await fetch(cfg.apiUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.1,
        max_tokens: 8000,
        thinking: { type: "disabled" },
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new ModelError(`HTTP ${res.status} ${body.slice(0, 200)}`);
    }
    const payload = await res.json();
    const content = payload?.choices?.[0]?.message?.content ?? "";
    try {
      return JSON.parse(content);
    } catch {
      const start = content.indexOf("{");
      const end = content.lastIndexOf("}");
      if (start < 0 || end <= start) throw new ModelError("返回不是 JSON");
      return JSON.parse(content.slice(start, end + 1));
    }
  } finally {
    clearTimeout(timer);
  }
}


async function callRepairModel(words) {
  const data = await postModel(REPAIR_PROMPT, `为下列 ${words.length} 个词重写释义：\n${JSON.stringify(words)}`);
  const items = Array.isArray(data) ? data : data?.items;
  if (!Array.isArray(items)) throw new ModelError("返回缺少 items 数组");
  const wanted = new Set(words);
  const seen = new Map();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const w = typeof raw.w === "string" ? raw.w.normalize("NFC").trim() : "";
    const z = typeof raw.z === "string" ? trimMeaning(raw.z) : "";
    if (!wanted.has(w) || seen.has(w) || !z) continue;
    if (z.replace(/[；;、，,。\s]/g, "") === w) continue; // 仍然重复词形，丢弃
    seen.set(w, z);
  }
  return seen;
}

function trimMeaning(value) {
  const cleaned = value
    .replace(/[「」『』“”"']/g, "")
    .replace(/\s+/g, "")
    .replace(/^[；;、,，。:：]+|[；;、,，。:：]+$/g, "");
  return cleaned.length > 24 ? `${cleaned.slice(0, 23)}…` : cleaned;
}

function parseItems(content, words) {
  let data;
  try {
    data = JSON.parse(content);
  } catch {
    const start = content.indexOf("{");
    const end = content.lastIndexOf("}");
    if (start < 0 || end <= start) throw new ModelError("返回不是 JSON");
    data = JSON.parse(content.slice(start, end + 1));
  }
  const items = Array.isArray(data) ? data : data?.items;
  if (!Array.isArray(items)) throw new ModelError("返回缺少 items 数组");
  const wanted = new Set(words);
  const seen = new Map();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const w = typeof raw.w === "string" ? raw.w.normalize("NFC").trim() : "";
    if (!wanted.has(w) || seen.has(w)) continue;
    const z = typeof raw.z === "string" ? trimMeaning(raw.z) : "";
    if (!z) continue;
    const r = typeof raw.r === "string" ? raw.r.trim() : "";
    seen.set(w, { w, r, z });
  }
  return seen;
}

const POS_ALLOW = new Set([
  "名詞", "代名詞", "動詞", "形容詞", "形容動詞", "副詞", "連体詞", "接続詞",
  "助詞", "助動詞", "感動詞", "接頭辞", "接尾辞", "連語", "その他",
]);

function normalizePos(value) {
  const head = String(value ?? "").split(/[・·、,，/(（]/)[0].trim();
  return POS_ALLOW.has(head) ? head : "その他";
}

async function callCompoundModel(words) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const res = await fetch(cfg.apiUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.1,
        max_tokens: 8000,
        thinking: { type: "disabled" },
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: COMPOUND_PROMPT },
          { role: "user", content: `判断并解释下列 ${words.length} 个汉字串：\n${JSON.stringify(words)}` },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new ModelError(`HTTP ${res.status} ${body.slice(0, 200)}`);
    }
    const payload = await res.json();
    const content = payload?.choices?.[0]?.message?.content ?? "";
    let data;
    try {
      data = JSON.parse(content);
    } catch {
      const start = content.indexOf("{");
      const end = content.lastIndexOf("}");
      if (start < 0 || end <= start) throw new ModelError("返回不是 JSON");
      data = JSON.parse(content.slice(start, end + 1));
    }
    const items = Array.isArray(data) ? data : data?.items;
    if (!Array.isArray(items)) throw new ModelError("返回缺少 items 数组");
    const wanted = new Set(words);
    const seen = new Map();
    for (const raw of items) {
      if (!raw || typeof raw !== "object") continue;
      const w = typeof raw.w === "string" ? raw.w.normalize("NFC").trim() : "";
      if (!wanted.has(w) || seen.has(w)) continue;
      if (raw.ok === false) {
        seen.set(w, { w, rejected: true });
        continue;
      }
      const z = trimMeaning(typeof raw.z === "string" ? raw.z : "");
      if (!z) {
        seen.set(w, { w, rejected: true });
        continue;
      }
      const r = typeof raw.r === "string" ? raw.r.trim() : "";
      seen.set(w, { w, r, z, p: normalizePos(raw.p) });
    }
    return seen;
  } finally {
    clearTimeout(timer);
  }
}

/** 复合动词候选 → 模型判定（ok=false 的临时组合/补助动词直接丢弃） */
async function callCompoundVerbModel(candidates) {
  const data = await postModel(
    COMPOUND_VERB_PROMPT,
    `判断下列 ${candidates.length} 个候选：\n${JSON.stringify(candidates)}`,
  );
  const items = Array.isArray(data) ? data : data?.items;
  if (!Array.isArray(items)) throw new ModelError("返回缺少 items 数组");
  const wanted = new Set(candidates.map((candidate) => candidate.w));
  const seen = new Set();
  const out = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const w = typeof raw.w === "string" ? raw.w.normalize("NFC").trim() : "";
    if (!wanted.has(w) || seen.has(w)) continue;
    seen.add(w);
    if (raw.ok === false) continue;
    const lemma =
      typeof raw.lemma === "string" && raw.lemma.trim() ? raw.lemma.normalize("NFC").trim() : w;
    const z = trimMeaning(typeof raw.z === "string" ? raw.z : "");
    const r = typeof raw.r === "string" ? raw.r.trim() : "";
    if (!z || !r) continue;
    out.push({ w, lemma, r, z });
  }
  return out;
}


async function callModel(words) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const res = await fetch(cfg.apiUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.1,
        max_tokens: 8000,
        thinking: { type: "disabled" },
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: `为下列 ${words.length} 个辞书形编写词条：\n${JSON.stringify(words)}` },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new ModelError(`HTTP ${res.status} ${body.slice(0, 200)}`);
    }
    const payload = await res.json();
    return parseItems(payload?.choices?.[0]?.message?.content ?? "", words);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// 缓存 + 并发
// ---------------------------------------------------------------------------

function shardName(index, words) {
  const hash = createHash("sha1").update(words.join("\u0000")).digest("hex").slice(0, 10);
  return `chunk-${String(index).padStart(3, "0")}-${hash}.json`;
}

async function readCache(name) {
  if (FORCE) return null;
  try {
    return JSON.parse(await readFile(new URL(name, cacheDir), "utf8"));
  } catch {
    return null;
  }
}

async function writeCache(name, payload) {
  await mkdir(cacheDir, { recursive: true });
  await writeFile(new URL(name, cacheDir), JSON.stringify(payload), "utf8");
}

async function runPool(tasks, limit, worker) {
  const results = new Array(tasks.length);
  let cursor = 0;
  async function pump() {
    while (cursor < tasks.length) {
      const index = cursor++;
      results[index] = await worker(tasks[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, pump));
  return results;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

const startedAt = Date.now();
const [{ articles, texts }, tokenizer] = await Promise.all([loadCorpus(), buildTokenizer()]);
const lemmas = analyze(tokenizer, texts);

const ordered = [...lemmas.entries()]
  .sort((a, b) => b[1].freq - a[1].freq || a[0].localeCompare(b[0], "ja"))
  .map(([word]) => word);

// 复用上一版词表：扩展年份范围时，已释义的辞书形不再请求模型
async function readPrevious() {
  if (FORCE) return null;
  try {
    return JSON.parse(await readFile(lexiconPath, "utf8"));
  } catch {
    return null;
  }
}
const previous = await readPrevious();
const reused = new Map();
if (Number(previous?.version) >= 2) {
  for (const [lemma, value] of Object.entries(previous.entries ?? {})) {
    if (lemmas.has(lemma)) reused.set(lemma, { w: lemma, r: value.r ?? "", z: value.z ?? "" });
  }
}
if (reused.size > 0) console.log(`复用已有词条 ${reused.size} 条（只请求新增词形）`);

const pendingWords = ordered.filter((w) => !reused.has(w));
const targets = pendingWords.slice(0, Number.isFinite(LIMIT) ? LIMIT : pendingWords.length);

const surfaceCount = [...lemmas.values()].reduce((sum, e) => sum + e.forms.size, 0);
console.log(
  `语料：${articles.length} 篇（${FROM_YEAR}—${TO_YEAR}），${texts.length} 段文本；` +
    `辞书形 ${lemmas.size}，活用形 ${surfaceCount}，本次处理 ${targets.length}`,
);

const shards = [];
for (let i = 0; i < targets.length; i += CHUNK_SIZE) shards.push(targets.slice(i, i + CHUNK_SIZE));

let cachedHits = 0;
let fetched = 0;
const errors = [];

const shardResults = await runPool(shards, CONCURRENCY, async (chunk, index) => {
  const name = shardName(index, chunk);
  const cached = await readCache(name);
  if (cached?.items) {
    cachedHits++;
    return cached.items;
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const items = [...(await callModel(chunk)).values()];
      await writeCache(name, { words: chunk, items });
      fetched++;
      const missing = chunk.length - items.length;
      console.log(
        `  [${index + 1}/${shards.length}] ${chunk.length} 词 → ${items.length} 条` +
          (missing > 0 ? `（缺 ${missing}，稍后补）` : ""),
      );
      return items;
    } catch (e) {
      if (attempt === 3) {
        errors.push({ index, message: e instanceof Error ? e.message : String(e) });
        console.warn(`  [${index + 1}/${shards.length}] 失败：${e instanceof Error ? e.message : String(e)}`);
        return [];
      }
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  return [];
});

/** @type {Map<string, {w:string,r:string,z:string}>} */
const glossed = new Map(reused);
for (const items of shardResults) for (const item of items) if (!glossed.has(item.w)) glossed.set(item.w, item);

const missingWords = targets.filter((w) => !glossed.has(w));
if (missingWords.length > 0) {
  console.log(`补漏：${missingWords.length} 个辞书形`);
  const retryShards = [];
  for (let i = 0; i < missingWords.length; i += 40) retryShards.push(missingWords.slice(i, i + 40));
  const retried = await runPool(retryShards, CONCURRENCY, async (chunk) => {
    try {
      return [...(await callModel(chunk)).values()];
    } catch {
      return [];
    }
  });
  for (const items of retried) for (const item of items) if (!glossed.has(item.w)) glossed.set(item.w, item);
}

// ---------------------------------------------------------------------------
// 复合词：被分词器切开的汉字串，补成整词条目（否则「画法」会被拆成「画」+「法」）
// ---------------------------------------------------------------------------

const compoundCandidates = collectCompounds(tokenizer, texts).filter((c) => !lemmas.has(c.word));
const compoundEntries = new Map();
const pendingCompounds = [];
for (const { word } of compoundCandidates) {
  const prev = Number(previous?.version) >= 2 ? previous.entries?.[word] : null;
  if (prev?.z && !FORCE) {
    compoundEntries.set(word, { r: prev.r ?? "", p: prev.p ?? "名詞", z: prev.z });
    continue;
  }
  pendingCompounds.push(word);
}

console.log(`复合词候选 ${compoundCandidates.length} 个（复用 ${compoundEntries.size}，待判定 ${pendingCompounds.length}）`);

if (pendingCompounds.length > 0) {
  const cShards = [];
  for (let i = 0; i < pendingCompounds.length; i += CHUNK_SIZE) {
    cShards.push(pendingCompounds.slice(i, i + CHUNK_SIZE));
  }
  const cResults = await runPool(cShards, CONCURRENCY, async (chunk, index) => {
    const name = `compound-${String(index).padStart(3, "0")}-${createHash("sha1").update(chunk.join("\u0000")).digest("hex").slice(0, 10)}.json`;
    const cached = await readCache(name);
    if (cached?.items) return cached.items;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const items = [...(await callCompoundModel(chunk)).values()];
        await writeCache(name, { words: chunk, items });
        console.log(`  [compound ${index + 1}/${cShards.length}] ${chunk.length} 串 → ${items.filter((x) => !x.rejected).length} 词`);
        return items;
      } catch (e) {
        if (attempt === 3) {
          console.warn(`  [compound ${index + 1}/${cShards.length}] 失败：${e instanceof Error ? e.message : String(e)}`);
          return [];
        }
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
    return [];
  });
  for (const items of cResults) {
    for (const item of items) {
      if (!item.rejected && item.z) compoundEntries.set(item.w, { r: item.r, p: item.p ?? "名詞", z: trimMeaning(item.z) });
    }
  }
}

// ---------------------------------------------------------------------------
// 复合动词：書き連ねる / 見まわす / 生まれ育つ 这类「連用形 + 动词」被分词器切开，
// 单独补成词条（规则见 shared/compound-verbs.mjs，模型只做判定与释义）
// ---------------------------------------------------------------------------

const verbCandidates = collectCompoundVerbs(tokenizer, texts)
  .filter((candidate) => !lemmas.has(candidate.word) && !compoundEntries.has(candidate.word))
  .map((candidate) => ({
    w: candidate.word,
    forms: [...candidate.forms].slice(0, 8),
    ctx: candidate.context,
    count: candidate.count,
  }));

const compoundVerbEntries = new Map();
const pendingVerbCompounds = [];
for (const candidate of verbCandidates) {
  const prev = Number(previous?.version) >= 2 ? previous.entries?.[candidate.w] : null;
  if (prev?.z && prev.p === "動詞" && !FORCE) {
    compoundVerbEntries.set(candidate.w, {
      r: prev.r ?? "",
      p: "動詞",
      z: prev.z,
      forms: candidate.forms,
    });
    continue;
  }
  pendingVerbCompounds.push(candidate);
}

console.log(
  `复合动词候选 ${verbCandidates.length} 个（复用 ${compoundVerbEntries.size}，待判定 ${pendingVerbCompounds.length}）`,
);

if (pendingVerbCompounds.length > 0) {
  const VERB_CHUNK = 40;
  const verbShards = [];
  for (let i = 0; i < pendingVerbCompounds.length; i += VERB_CHUNK) {
    verbShards.push(pendingVerbCompounds.slice(i, i + VERB_CHUNK));
  }
  const formsByWord = new Map(pendingVerbCompounds.map((candidate) => [candidate.w, candidate.forms]));
  const verbResults = await runPool(verbShards, CONCURRENCY, async (chunk, index) => {
    const words = chunk.map((candidate) => candidate.w);
    const name = `verb-compound-${String(index).padStart(3, "0")}-${createHash("sha1").update(words.join("\u0000")).digest("hex").slice(0, 10)}.json`;
    const cached = await readCache(name);
    if (cached?.items) return cached.items;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const items = await callCompoundVerbModel(chunk);
        await writeCache(name, { words, items });
        console.log(
          `  [verb ${index + 1}/${verbShards.length}] ${chunk.length} 个候选 → ${items.length} 个复合动词`,
        );
        return items;
      } catch (e) {
        if (attempt === 3) {
          console.warn(
            `  [verb ${index + 1}/${verbShards.length}] 失败：${e instanceof Error ? e.message : String(e)}`,
          );
          return [];
        }
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
    return [];
  });
  for (const items of verbResults) {
    for (const item of items) {
      const forms = new Set(compoundVerbEntries.get(item.lemma)?.forms ?? []);
      for (const form of formsByWord.get(item.w) ?? []) forms.add(form);
      if (item.w !== item.lemma) forms.add(item.w);
      forms.delete(item.lemma);
      compoundVerbEntries.set(item.lemma, {
        r: item.r,
        p: "動詞",
        z: trimMeaning(item.z),
        forms: [...forms].sort(),
      });
    }
  }
}

// 归并输出
const entries = {};
let withReading = 0;
const merged = [];
for (const [lemma, info] of lemmas.entries()) {
  const gloss = glossed.get(lemma);
  if (!gloss) continue;
  const best = [...info.direct.entries()].sort((a, b) => b[1] - a[1])[0];
  const reading = (best ? best[0] : "") || gloss.r || "";
  if (reading) withReading += 1;
  merged.push([
    lemma,
    {
      r: reading,
      p: info.p,
      // 缓存里可能是旧版未清洗的释义，写盘前统一再洗一次（幂等）
      z: trimMeaning(gloss.z),
      f: [...info.forms].sort(),
    },
  ]);
}
for (const [word, item] of compoundEntries) {
  if (lemmas.has(word)) continue;
  if (item.r) withReading += 1;
  merged.push([word, { r: item.r, p: item.p || "名詞", z: trimMeaning(item.z), f: [...new Set(item.f ?? [])].sort() }]);
}
// 复合动词：辞书形作键，语料里出现过的词形（書き連ね 等）作活用形，划词时长匹配直接命中
for (const [word, item] of compoundVerbEntries) {
  if (lemmas.has(word) || compoundEntries.has(word)) continue;
  if (item.r) withReading += 1;
  merged.push([
    word,
    { r: item.r, p: "動詞", z: trimMeaning(item.z), f: [...new Set(item.forms ?? [])].sort() },
  ]);
}
// 释义与词形完全相同的条目（画法 → 画法）：再问一次，换成有信息量的解释
const needRepair = merged
  .filter(([word, value]) => value.z.replace(/[；;、，,。\s]/g, "") === word)
  .map(([word]) => word);
if (needRepair.length > 0) {
  console.log(`释义与词形相同 ${needRepair.length} 条，重写中……`);
  const rShards = [];
  for (let i = 0; i < needRepair.length; i += CHUNK_SIZE) rShards.push(needRepair.slice(i, i + CHUNK_SIZE));
  const repaired = new Map();
  await runPool(rShards, CONCURRENCY, async (chunk, index) => {
    const name = `repair-${String(index).padStart(3, "0")}-${createHash("sha1").update(chunk.join("\u0000")).digest("hex").slice(0, 10)}.json`;
    const cached = await readCache(name);
    if (cached?.items) {
      for (const item of cached.items) repaired.set(item.w, item.z);
      return;
    }
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const map = await callRepairModel(chunk);
        const items = [...map.entries()].map(([w, z]) => ({ w, z }));
        await writeCache(name, { words: chunk, items });
        for (const item of items) repaired.set(item.w, item.z);
        return;
      } catch (e) {
        if (attempt === 3) {
          console.warn(`  [repair ${index + 1}/${rShards.length}] 失败：${e instanceof Error ? e.message : String(e)}`);
          return;
        }
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  });
  let fixed = 0;
  for (const [word, value] of merged) {
    const z = repaired.get(word);
    if (z) {
      value.z = z;
      fixed += 1;
    }
  }
  console.log(`  已重写 ${fixed}/${needRepair.length} 条`);
}

merged.sort((a, b) => a[0].localeCompare(b[0], "ja"));
for (const [word, value] of merged) entries[word] = value;

const payload = {
  version: 3,
  range: [FROM_YEAR, TO_YEAR],
  generatedAt: new Date().toISOString(),
  count: Object.keys(entries).length,
  entries,
};

await writeFile(lexiconPath, `${JSON.stringify(payload)}\n`, "utf8");

const bytes = Buffer.byteLength(JSON.stringify(payload));
const stillMissing = targets.filter((w) => !glossed.has(w));
console.log(
  `完成：词条 ${payload.count}（有读音 ${withReading}），体积 ${(bytes / 1024).toFixed(1)}KB，` +
    `缓存命中 ${cachedHits} 片，新请求 ${fetched} 片，耗时 ${Math.round((Date.now() - startedAt) / 1000)}s`,
);
if (stillMissing.length > 0) {
  console.warn(`未生成释义 ${stillMissing.length} 个，示例：${stillMissing.slice(0, 20).join("、")}`);
}
if (errors.length > 0) {
  console.warn(`失败分片 ${errors.length} 个，可重跑本脚本补齐（已成功的走缓存）`);
}
