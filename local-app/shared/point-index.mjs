/**
 * 考点地图：手册考点的数据校验 + 真题检索（正文 / 空位题 / 用法辨析题）。
 *
 * 定位：这是「考点 ↔ 真题」的唯一事实来源，服务端、导出脚本与测试共用。
 * 纯确定性文本处理，不调用模型、不引入依赖。
 *
 * 四条不可回退的约束：
 *   1. 检索面 = 全部正文 + 「空位题」题面 + 「用法辨析题」题面；词汇/读音/理解题永不进入。
 *   2. 完型题面以「题」为单位：同题多个选项命中只计一处，偏移覆盖整题题目块。
 *   3. 命中偏移基准 = explainText()，前端可直接用于选区高亮。
 *   4. 同一句/同一题只计一次，考频是「考查处数」而非「出现次数」。
 */

import { canonicalText, explainText, questionLayout, questionsOf } from "./explain-text.mjs";
import { blankAnchor, blankMarkerOf, hasBlankInBody, normalizeJa } from "./quiz-context.mjs";

/** 题型展示顺序：完型在前，翻译其次，阅读最后 */
const SECTION_RANK = { cloze: 0, translation: 1, reading: 2 };

/** 命中类型排序：辨析题 > 空位题 > 正文 */
const KIND_RANK = { usage: 0, blank: 1, body: 2 };

const DEFAULT_MAX_HITS = 800;
const DEFAULT_SENTENCE_LIMIT = 180;

/** 用法辨析题的题干特征：同じ/違う + 使い方/用法 */
const USAGE_STEM = /(同じ|違う|異なる|ちがう)[^。]{0,8}(使い方|用法)/;

/** 句子边界：句末标点与换行 */
const SENTENCE_END = new Set(["。", "．", "！", "？", "!", "?"]);


/** 归一化：NFKC、去空白、去引号，用于考点别名与空位比较 */
export function normalizeKey(text) {
  return normalizeJa(text).replace(/[「」『』]/g, "");
}


/**
 * 校验并规范化 `data/points.json`。
 * 结构错误一律抛错（构建/测试期暴露），不做静默兜底。
 */
export function normalizePointData(raw) {
  if (!raw || typeof raw !== "object") throw new Error("points.json 顶层必须是对象");
  const sections = Array.isArray(raw.sections) ? raw.sections : [];
  const points = Array.isArray(raw.points) ? raw.points : [];
  if (sections.length === 0) throw new Error("points.json 缺少 sections");
  if (points.length === 0) throw new Error("points.json 缺少 points");

  const sectionIds = new Set();
  const normalizedSections = sections.map((s, i) => {
    if (!s || typeof s.id !== "string" || !s.id) throw new Error(`sections[${i}] 缺少 id`);
    if (sectionIds.has(s.id)) throw new Error(`sections 中 id 重复：${s.id}`);
    sectionIds.add(s.id);
    return {
      id: s.id,
      no: String(s.no ?? ""),
      title: String(s.title ?? ""),
      intro: String(s.intro ?? ""),
    };
  });

  const pointIds = new Set();
  const normalizedPoints = points.map((p, i) => {
    if (!p || typeof p.id !== "string" || !p.id) throw new Error(`points[${i}] 缺少 id`);
    if (pointIds.has(p.id)) throw new Error(`points 中 id 重复：${p.id}`);
    pointIds.add(p.id);
    if (!sectionIds.has(p.section)) throw new Error(`考点 ${p.id} 的 section 不存在：${p.section}`);
    if (typeof p.name !== "string" || !p.name.trim()) throw new Error(`考点 ${p.id} 缺少 name`);

    const usages = Array.isArray(p.usages) ? p.usages : [];
    if (usages.length === 0) throw new Error(`考点 ${p.id} 至少需要一条用法`);

    const normalizedUsages = usages.map((u, ui) => {
      if (!u || typeof u.label !== "string" || !u.label.trim()) {
        throw new Error(`考点 ${p.id} 的第 ${ui + 1} 条用法缺少 label`);
      }
      const examples = Array.isArray(u.examples) ? u.examples : [];
      if (examples.length === 0) throw new Error(`考点 ${p.id} 的用法「${u.label}」缺少例句`);
      const normalizedExamples = examples.map((e, ei) => {
        if (!e || typeof e.ja !== "string" || !e.ja.trim() || typeof e.zh !== "string") {
          throw new Error(`考点 ${p.id} 用法「${u.label}」的例句 ${ei + 1} 不完整`);
        }
        return { ja: e.ja, zh: e.zh };
      });
      return {
        key: String(u.key ?? String(ui + 1)),
        label: u.label,
        note: String(u.note ?? ""),
        examples: normalizedExamples,
      };
    });

    const patterns = Array.isArray(p.patterns)
      ? p.patterns.map((t) => String(t)).filter((t) => t.length > 0)
      : [];
    const aliases = Array.isArray(p.aliases)
      ? p.aliases.map((t) => String(t)).filter((t) => t.trim().length > 0)
      : [];
    const alsoIn = Array.isArray(p.alsoIn) ? p.alsoIn.map((s) => String(s)) : [];
    for (const section of alsoIn) {
      if (!sectionIds.has(section)) throw new Error(`考点 ${p.id} 的 alsoIn 指向不存在的节：${section}`);
      if (section === p.section) throw new Error(`考点 ${p.id} 的 alsoIn 不应包含自身所在节`);
    }

    return {
      id: p.id,
      section: p.section,
      group: String(p.group ?? ""),
      name: p.name,
      summary: String(p.summary ?? ""),
      patterns,
      aliases,
      alsoIn,
      searchNote: String(p.searchNote ?? ""),
      usages: normalizedUsages,
    };
  });

  return {
    version: Number(raw.version ?? 1),
    source: {
      title: String(raw.source?.title ?? ""),
      author: String(raw.source?.author ?? ""),
      pages: Number(raw.source?.pages ?? 0),
      note: String(raw.source?.note ?? ""),
    },
    sections: normalizedSections,
    points: normalizedPoints,
  };
}


/* ------------------------------------------------------------------ *
 * 题面识别
 * ------------------------------------------------------------------ */

/** 是否是用法辨析题（「文中の「X」と同じ使い方のものはどれか」） */
export function isUsageQuestion(stem) {
  return USAGE_STEM.test(String(stem ?? ""));
}

/** 辨析题问的是「相同」还是「不同」用法 */
export function usageRelation(stem) {
  return /違う|異なる|ちがう/.test(String(stem ?? "")) ? "different" : "same";
}

/**
 * 从辨析题题干里取出目标形式：
 *   「…」の「(ら)れる」と同じ使い方…  → (ら)れる
 *   文中の「ところ」と同じ使い方…      → ところ
 */
export function parseUsageTarget(stem) {
  const text = String(stem ?? "");
  const two = /「[^」]{1,80}」\s*の\s*「([^」]{1,16})」/.exec(text);
  if (two) return two[1];
  const one = /「([^」]{1,16})」\s*(?:と|の)?[^。]{0,6}(?:同じ|違う|異なる|ちがう)/.exec(text);
  if (one) return one[1];
  const bare = /「([^」]{1,16})」/.exec(text);
  return bare ? bare[1] : null;
}


/* ------------------------------------------------------------------ *
 * 考点别名（仅用于辨析题绑定，不参与字面检索）
 * ------------------------------------------------------------------ */

function aliasesOf(point) {
  const raw = [point.name, ...point.patterns, ...(point.aliases ?? [])];
  // 「ため（に）」「よう（ように／ような／ようだ）」→ 括号前的本体也要能命中
  raw.push(point.name.replace(/[（(].*$/, ""));
  const paren = /[（(]([^）)]+)[）)]/.exec(point.name);
  if (paren) raw.push(...paren[1].split(/[／/・、,]/));
  raw.push(...point.name.split(/[／/・、,]/));
  raw.push(point.name.replace(/^[～~]+/, ""));
  return [...new Set(raw.map(normalizeKey).filter(Boolean))];
}

function buildAliasIndex(points) {
  const index = new Map();
  // 第九节是「同用法辨析」的归口：同一别名被多处占用时（如格助词「と」与接续「と」），
  // 优先绑到第九节的条目，避免辨析题落到词性完全不同的考点上。
  const ordered = [...points].sort((a, b) => Number(b.section === "s9") - Number(a.section === "s9"));
  for (const point of ordered) {
    for (const alias of aliasesOf(point)) {
      if (!index.has(alias)) index.set(alias, point.id);
    }
  }
  return index;
}


/* ------------------------------------------------------------------ *
 * 题面索引
 * ------------------------------------------------------------------ */

/**
 * 把文章里的题目分成「用法辨析题」与「空位题」，并预先算好题面切片。
 * 词汇/读音/理解题在这里被过滤掉。
 */
function buildQuestionIndex(articles) {
  const byArticle = new Map();
  for (const article of articles) {
    const questions = questionsOf(article);
    if (questions.length === 0) continue;
    const layout = questionLayout(article);
    const text = explainText(article);
    const byNumber = new Map(questions.map((q) => [q.number, q]));
    const entries = [];

    for (const ql of layout.questions) {
      const question = byNumber.get(ql.number);
      if (!question) continue;
      const last = ql.options[ql.options.length - 1];
      const end = last ? last.textBase + last.text.length : ql.stemBase + ql.stem.length;
      const usage = isUsageQuestion(question.stem);
      const marker = blankMarkerOf(question.stem);
      const blank = !usage && Boolean(marker) && hasBlankInBody(article, marker);
      if (!usage && !blank) continue;

      const optionRanges = ql.options.map((o) => ({
        label: o.label.replace("．", ""),
        text: o.text,
        start: o.textBase,
        end: o.textBase + o.text.length,
      }));
      entries.push({
        number: question.number,
        stem: question.stem,
        kind: usage ? "usage" : "blank",
        marker: marker ?? null,
        start: ql.numberBase,
        end,
        face: text.slice(ql.numberBase, end),
        optionRanges,
      });
    }

    if (entries.length > 0) byArticle.set(article.id, entries);
  }
  return byArticle;
}


/** 在正文里宽松定位一段引文（NFKC 去空白后匹配，再映射回原文偏移） */
function locateQuote(body, quote) {
  const needle = normalizeKey(quote);
  if (!needle) return { found: false, text: quote, start: null, end: null };
  const haystack = normalizeJa(body);
  const at = haystack.indexOf(needle);
  if (at < 0) return { found: false, text: quote, start: null, end: null };

  // haystack 是 NFKC+去空白后的串，长度与原文不一致：逐段换算回原文下标
  let raw = 0;
  let normalized = 0;
  let startRaw = -1;
  let endRaw = -1;
  const targetEnd = at + needle.length;
  while (raw < body.length) {
    if (normalized === at) startRaw = raw;
    if (normalized === targetEnd) {
      endRaw = raw;
      break;
    }
    const ch = body[raw];
    const piece = normalizeJa(ch);
    normalized += piece.length;
    raw += 1;
    if (normalized === at) startRaw = raw;
    if (normalized === targetEnd) {
      endRaw = raw;
      break;
    }
  }
  if (startRaw < 0 || endRaw < 0) return { found: false, text: quote, start: null, end: null };
  return { found: true, text: quote, start: startRaw, end: endRaw };
}


/**
 * 扫描全部文章，把用法辨析题绑定到考点。
 *
 * @returns {{ byPoint: Map<string, Array<object>>, free: Array<object>, aliasIndex: Map<string,string> }}
 */
export function indexUsageQuestions(articles, data) {
  const aliasIndex = buildAliasIndex(data.points);
  const byPoint = new Map();
  const free = [];

  for (const article of articles) {
    const questions = questionsOf(article);
    if (questions.length === 0) continue;
    const layout = questionLayout(article);
    const text = explainText(article);
    const body = canonicalText(article);
    const byNumber = new Map(questions.map((q) => [q.number, q]));

    for (const ql of layout.questions) {
      const question = byNumber.get(ql.number);
      if (!question || !isUsageQuestion(question.stem)) continue;
      const target = parseUsageTarget(question.stem);
      if (!target) continue;
      const last = ql.options[ql.options.length - 1];
      const end = last ? last.textBase + last.text.length : ql.stemBase + ql.stem.length;
      const quoteMatch = /「([^」]{4,80})」/.exec(question.stem);
      const passage = quoteMatch ? locateQuote(body, quoteMatch[1]) : null;

      const ref = {
        articleId: article.id,
        year: article.year,
        section: article.section,
        passageIndex: article.passageIndex,
        title: article.title,
        number: question.number,
        stem: question.stem,
        target,
        targetKey: normalizeKey(target),
        relation: usageRelation(question.stem),
        start: ql.numberBase,
        end,
        face: text.slice(ql.numberBase, end),
        options: ql.options.map((o) => ({ label: o.label.replace("．", ""), text: o.text })),
        passage: passage ?? { found: false, text: quoteMatch ? quoteMatch[1] : "", start: null, end: null },
      };

      const pointId = aliasIndex.get(ref.targetKey) ?? null;
      if (pointId) {
        const list = byPoint.get(pointId) ?? [];
        list.push(ref);
        byPoint.set(pointId, list);
      } else {
        free.push(ref);
      }
    }
  }

  return { byPoint, free, aliasIndex };
}


/* ------------------------------------------------------------------ *
 * 句子切分
 * ------------------------------------------------------------------ */

function sentenceBounds(text, start, end) {
  let s = start;
  while (s > 0) {
    const prev = text[s - 1];
    if (prev === "\n" || SENTENCE_END.has(prev)) break;
    s -= 1;
  }
  let e = end;
  while (e < text.length) {
    const ch = text[e];
    if (ch === "\n") break;
    e += 1;
    if (SENTENCE_END.has(ch)) break;
  }
  return { start: s, end: e };
}


/**
 * 抽出包含 [start,end) 的句子，供「正文命中」展示。
 * 句子过长时以匹配处为中心截窗，两侧补「…」，并同步换算匹配偏移。
 */
export function sentenceOf(text, matches, options = {}) {
  const limit = options.limit ?? DEFAULT_SENTENCE_LIMIT;
  const first = matches[0];
  const last = matches[matches.length - 1];
  const bounds = sentenceBounds(text, first.start, last.end);

  let from = bounds.start;
  let to = bounds.end;
  let clippedStart = false;
  let clippedEnd = false;

  if (to - from > limit) {
    const center = Math.round((first.start + last.end) / 2);
    from = Math.max(bounds.start, center - Math.floor(limit / 2));
    to = Math.min(bounds.end, from + limit);
    from = Math.max(bounds.start, to - limit);
    clippedStart = from > bounds.start;
    clippedEnd = to < bounds.end;
  }

  const core = text.slice(from, to);
  const sentence = `${clippedStart ? "…" : ""}${core}${clippedEnd ? "…" : ""}`;
  const shift = from - (clippedStart ? 1 : 0);
  return {
    sentence,
    sentenceStart: bounds.start,
    sentenceEnd: bounds.end,
    clamped: clippedStart || clippedEnd,
    matches: matches.map((m) => ({
      start: m.start - shift,
      end: m.end - shift,
      term: m.term,
    })),
  };
}


/* ------------------------------------------------------------------ *
 * 索引
 * ------------------------------------------------------------------ */

function articleOrder(a, b) {
  return (
    b.year - a.year ||
    (SECTION_RANK[a.section] ?? 9) - (SECTION_RANK[b.section] ?? 9) ||
    a.passageIndex - b.passageIndex
  );
}

function bucketOf(kind, section) {
  if (kind === "usage") return "usage";
  if (kind === "blank") return section === "reading" ? "blankReading" : "blankCloze";
  if (section === "translation") return "translation";
  if (section === "reading") return "readingBody";
  return "clozeBody";
}


/**
 * 建立「考点 → 真题命中」索引。
 *
 * @param {Array<object>} articles
 * @param {ReturnType<typeof normalizePointData>} data
 * @param {{maxHits?:number, sentenceLimit?:number, scanQuiz?:boolean}} [options]
 */
export function buildPointIndex(articles, data, options = {}) {
  const scanQuiz = options.scanQuiz !== false;
  const maxHits = options.maxHits ?? DEFAULT_MAX_HITS;
  const sentenceLimit = options.sentenceLimit ?? DEFAULT_SENTENCE_LIMIT;
  const sorted = [...articles].sort(articleOrder);
  const questionIndex = scanQuiz ? buildQuestionIndex(sorted) : new Map();
  const { byPoint: usageByPoint } = scanQuiz
    ? indexUsageQuestions(sorted, data)
    : { byPoint: new Map() };

  const byId = {};
  let totalHits = 0;
  let pointsWithHits = 0;

  for (const point of data.points) {
    const terms = point.patterns;
    const collected = [];

    // 1) 正文
    for (const article of sorted) {
      if (!Array.isArray(article.paragraphs)) continue;
      const body = canonicalText(article);
      if (!body || terms.length === 0) continue;
      const sentences = new Map();
      for (const term of terms) {
        let at = body.indexOf(term);
        while (at >= 0) {
          const bounds = sentenceBounds(body, at, at + term.length);
          let record = sentences.get(bounds.start);
          if (!record) {
            record = { start: bounds.start, end: bounds.end, matches: [] };
            sentences.set(bounds.start, record);
          }
          record.matches.push({ start: at, end: at + term.length, term });
          at = body.indexOf(term, at + term.length);
        }
      }
      for (const record of sentences.values()) {
        record.matches.sort((a, b) => a.start - b.start || b.end - a.end);
        collected.push({ kind: "body", article, start: record.start, end: record.end, matches: record.matches });
      }
    }

    // 2) 空位题题面（以题为单位）
    if (scanQuiz) {
      for (const article of sorted) {
        const entries = questionIndex.get(article.id) ?? [];
        for (const entry of entries) {
          if (entry.kind !== "blank" || terms.length === 0) continue;
          const matches = [];
          for (const term of terms) {
            let at = entry.face.indexOf(term);
            while (at >= 0) {
              const abs = entry.start + at;
              const option = entry.optionRanges.find((o) => abs >= o.start && abs < o.end);
              matches.push({
                start: abs,
                end: abs + term.length,
                term,
                field: option ? "option" : "stem",
                label: option ? option.label : null,
              });
              at = entry.face.indexOf(term, at + term.length);
            }
          }
          if (matches.length === 0) continue;
          collected.push({ kind: "blank", article, entry, start: entry.start, end: entry.end, matches });
        }
      }

      // 3) 用法辨析题（按目标形式绑定，不依赖字面命中）
      for (const ref of usageByPoint.get(point.id) ?? []) {
        const article = sorted.find((a) => a.id === ref.articleId);
        if (!article) continue;
        const matches = [];
        if (terms.length > 0) {
          for (const term of terms) {
            let at = ref.face.indexOf(term);
            while (at >= 0) {
              matches.push({ start: ref.start + at, end: ref.start + at + term.length, term });
              at = ref.face.indexOf(term, at + term.length);
            }
          }
        }
        collected.push({
          kind: "usage",
          article,
          ref,
          start: ref.start,
          end: ref.end,
          matches: matches.sort((a, b) => a.start - b.start),
        });
      }
    }

    // 排序：类型（辨析 > 空位 > 正文）→ 年份新→旧 → 题型 → 篇目 → 位置
    collected.sort(
      (a, b) =>
        KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
        b.article.year - a.article.year ||
        (SECTION_RANK[a.article.section] ?? 9) - (SECTION_RANK[b.article.section] ?? 9) ||
        a.article.passageIndex - b.article.passageIndex ||
        a.start - b.start,
    );

    const byYear = {};
    const byBucket = {};
    const articleIds = new Set();
    for (const item of collected) {
      const year = String(item.article.year);
      byYear[year] = (byYear[year] ?? 0) + 1;
      const bucket = bucketOf(item.kind, item.article.section);
      byBucket[bucket] = (byBucket[bucket] ?? 0) + 1;
      articleIds.add(item.article.id);
    }

    const hits = collected.slice(0, maxHits).map((item) => {
      const article = item.article;
      const base = {
        articleId: article.id,
        year: article.year,
        section: article.section,
        passageIndex: article.passageIndex,
        title: article.title,
        kind: item.kind,
        scope: item.kind === "body" ? "body" : "quiz",
        // 偏移基准与 explainText() 一致，前端可直接拿去恢复高亮
        start: item.kind === "body" ? item.start : item.start,
        end: item.kind === "body" ? item.end : item.end,
      };

      if (item.kind === "body") {
        const shaped = sentenceOf(canonicalText(article), item.matches, { limit: sentenceLimit });
        return {
          ...base,
          sentence: shaped.sentence,
          sentenceClamped: shaped.clamped,
          matches: shaped.matches,
          quiz: null,
        };
      }

      if (item.kind === "blank") {
        const entry = item.entry;
        const blank = entry.marker ? blankAnchor(article, entry.marker) : { found: false, paragraphIndex: -1, before: "", after: "" };
        return {
          ...base,
          sentence: entry.face,
          sentenceClamped: false,
          matches: item.matches.map((m) => ({
            start: m.start - entry.start,
            end: m.end - entry.start,
            term: m.term,
            field: m.field,
            label: m.label,
          })),
          quiz: {
            number: entry.number,
            kind: "blank",
            stem: entry.stem,
            marker: entry.marker,
            blank: { found: blank.found, paragraphIndex: blank.paragraphIndex, before: blank.before, after: blank.after },
            options: entry.optionRanges.map((o) => ({
              label: o.label,
              text: o.text,
              matches: item.matches
                .filter((m) => m.start >= o.start && m.start < o.end)
                .map((m) => ({ start: m.start - o.start, end: m.end - o.start, term: m.term })),
            })),
          },
        };
      }

      const ref = item.ref;
      return {
        ...base,
        sentence: ref.face,
        sentenceClamped: false,
        matches: item.matches.map((m) => ({ start: m.start - ref.start, end: m.end - ref.start, term: m.term })),
        quiz: {
          number: ref.number,
          kind: "usage",
          stem: ref.stem,
          quoted: ref.target,
          sameOrDifferent: ref.relation,
          passage: ref.passage,
          options: ref.options.map((o) => ({ label: o.label, text: o.text, matches: [] })),
          blank: null,
        },
      };
    });

    byId[point.id] = {
      id: point.id,
      count: collected.length,
      articleCount: articleIds.size,
      byYear,
      byBucket,
      hits,
    };
    totalHits += collected.length;
    if (collected.length > 0) pointsWithHits += 1;
  }

  return {
    byId,
    totals: {
      points: data.points.length,
      usages: data.points.reduce((n, p) => n + p.usages.length, 0),
      hits: totalHits,
      pointsWithHits,
      articles: articles.length,
    },
  };
}


/** 考点列表：按手册节次分组，附用法数、考频与辨析题数，供前端侧栏直接渲染。 */
export function buildPointListView(data, index) {
  const sections = data.sections.map((section) => {
    const own = data.points.filter((p) => p.section === section.id);
    const refs = data.points.filter((p) => (p.alsoIn ?? []).includes(section.id));
    const points = [...own, ...refs].map((p) => {
      const stat = index.byId[p.id];
      return {
        id: p.id,
        name: p.name,
        group: p.group,
        summary: p.summary,
        searchNote: p.searchNote,
        usageCount: p.usages.length,
        searchable: p.patterns.length > 0,
        count: stat?.count ?? 0,
        articleCount: stat?.articleCount ?? 0,
        byYear: stat?.byYear ?? {},
        compareCount: stat?.byBucket?.usage ?? 0,
        ref: p.section !== section.id,
        primarySection: p.section,
      };
    });
    return { ...section, points };
  });

  const ranked = data.points
    .map((p) => {
      const stat = index.byId[p.id];
      return {
        id: p.id,
        name: p.name,
        section: p.section,
        count: stat?.count ?? 0,
        articleCount: stat?.articleCount ?? 0,
        compareCount: stat?.byBucket?.usage ?? 0,
      };
    })
    .filter((p) => p.count > 0)
    .sort((a, b) => b.articleCount - a.articleCount || b.count - a.count || a.id.localeCompare(b.id));

  return { sections, ranked };
}
