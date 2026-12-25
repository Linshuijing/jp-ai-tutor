/**
 * 考点地图的接口类型与取数函数。
 *
 * 数据源：`GET /api/points`（九节分类 + 各考点用量/命中数）、
 *        `GET /api/points/:id`（用法分组 + 真题命中）。
 * 命中偏移与 `explainText()` 的正文一致，可直接拿去恢复选区高亮。
 */

export interface PointUsageExample {
  ja: string;
  zh: string;
}

export interface PointUsage {
  key: string;
  label: string;
  note: string;
  examples: PointUsageExample[];
}

export interface PointListItem {
  id: string;
  name: string;
  group: string;
  summary: string;
  usageCount: number;
  /** 是否有可检索的字面形式；助词、活用类考点为 false */
  searchable: boolean;
  /** 字面检索形式（随清单一并下发，供划词时反查「这属于哪个考点」） */
  patterns: string[];
  /** 别名 */
  aliases: string[];
  /** 题库里可刷的题数；对不上题库的考点为 0 */
  quizCount: number;
  /** 真题命中句数（同句多次只计一次） */
  count: number;
  /** 覆盖的真题篇数 */
  articleCount: number;
  /** 考查处数的分年分布 `{"2019":2,…}`（列表不下发时为空） */
  byYear?: Record<string, number>;
  /** 字面检索的边界说明（没有 patterns 的考点会提示） */
  searchNote?: string;
}

export interface PointSection {
  id: string;
  no: string;
  title: string;
  intro: string;
  points: PointListItem[];
}

export interface RankedPoint {
  id: string;
  name: string;
  section: string;
  count: number;
  articleCount: number;
}

export interface PointMapPayload {
  version: number;
  source: { title: string; author: string; pages: number; note: string };
  totals: {
    points: number;
    usages: number;
    hits: number;
    pointsWithHits: number;
    articles: number;
  };
  sections: PointSection[];
  ranked: RankedPoint[];
  freeUsageQuestions?: FreeUsageQuestion[];
  analysisAvailable?: boolean;
}

export interface HitAnalysis {
  slot: "self" | "passage" | "A" | "B" | "C" | "D";
  usage: string | null;
  label: string;
  meaning: string;
  reason: string;
  confidence: number;
  missing: boolean;
}

export interface QuizOption {
  label: string;
  text: string;
  matches?: { start: number; end: number; term: string }[];
}

export interface QuizInfo {
  number: number;
  kind: "blank" | "usage";
  stem: string;
  marker?: string | null;
  quoted?: string;
  sameOrDifferent?: "same" | "different";
  passage?: { text: string; start: number | null; end: number | null; found: boolean };
  options: QuizOption[];
  blank?: { found: boolean; paragraphIndex: number; before: string; after: string } | null;
}

export type HitKind = "body" | "blank" | "usage";

export interface PointHit {
  articleId: string;
  year: number;
  section: string;
  passageIndex: number;
  title: string;
  kind: HitKind;
  scope: "body" | "quiz";
  /** 命中句在正文中的绝对偏移（UTF-16，左闭右开） */
  start: number;
  end: number;
  /** 展示用句子；过长时以「…」截断 */
  sentence: string;
  /** sentence 是否被截窗（仅正文命中可能为 true） */
  sentenceClamped?: boolean;
  /** 命中片段相对 sentence 的偏移，用于高亮 */
  matches: { start: number; end: number; term: string }[];
  quiz?: QuizInfo | null;
  analyses?: HitAnalysis[];
}

export interface UsageStat {
  key: string;
  label: string;
  count: number;
  special?: boolean;
}

export interface FreeUsageQuestion {
  articleId: string;
  year: number;
  section: string;
  passageIndex: number;
  number: number;
  /** 整题题目块在可讲解文本中的区间 */
  start: number;
  end: number;
  stem: string;
  target: string;
  relation: "same" | "different";
  passage: { text: string; start: number | null; end: number | null; found: boolean };
  options: QuizOption[];
  analyses: HitAnalysis[];
}

export interface PointDetailPayload {
  point: PointListItem & {
    sectionNo: string;
    sectionTitle: string;
    patterns: string[];
    usages: PointUsage[];
  };
  count: number;
  articleCount: number;
  byYear: Record<string, number>;
  byBucket: Record<string, number>;
  usageStats: UsageStat[];
  analysis: {
    available: boolean;
    coverage: number;
    analysedSlots: number;
    totalSlots: number;
    harness: string;
    generatedAt: string;
    corpusStale: boolean;
  };
  hits: PointHit[];
  truncated: boolean;
}

const SECTION_LABEL: Record<string, string> = { reading: "阅读", translation: "翻译", cloze: "完型" };

export function sectionLabel(section: string): string {
  return SECTION_LABEL[section] ?? section;
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { error?: { message?: string } };
      if (payload?.error?.message) message = payload.error.message;
    } catch {
      // 非 JSON 错误体，保留状态码
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export async function fetchPointMap(signal?: AbortSignal): Promise<PointMapPayload> {
  return readJson<PointMapPayload>(await fetch("/api/points", { signal }));
}

export async function fetchPointDetail(id: string, signal?: AbortSignal): Promise<PointDetailPayload> {
  return readJson<PointDetailPayload>(
    await fetch(`/api/points/${encodeURIComponent(id)}`, { signal }),
  );
}


/** 题目 → 考点反查（GET /api/questions/:articleId/:number/points） */
export interface QuestionPointEntry {
  point: { id: string; name: string; group: string; sectionNo: string; sectionTitle: string };
  /** 本题命中：题目块区间与主判读 */
  here: { kind: HitKind; usage: HitAnalysis | null; start: number; end: number }[];
  relatedCount: number;
  relatedByYear: Record<string, number>;
  /** 同考点还考过的题目（不含本题），最多 12 处 */
  related: {
    articleId: string;
    year: number;
    section: string;
    passageIndex: number;
    number: number;
    kind: HitKind;
    start: number;
    end: number;
  }[];
}

export interface QuestionPointsPayload {
  articleId: string;
  number: number;
  points: QuestionPointEntry[];
}

export async function fetchQuestionPoints(
  articleId: string,
  number: number,
  signal?: AbortSignal,
): Promise<QuestionPointsPayload> {
  return readJson<QuestionPointsPayload>(
    await fetch(`/api/questions/${encodeURIComponent(articleId)}/${number}/points`, { signal }),
  );
}


/* ------------------------------------------------------------------ *
 * 划词 → 考点：选中的词句里出现了哪个考点的字面形式
 * ------------------------------------------------------------------ */

export interface PointTerm {
  id: string;
  name: string;
}

interface LookupEntry {
  term: string;
  point: PointTerm;
}

/** 去掉手册名里的装饰（～、括号补充、引号），得到可字面匹配的形式。 */
function plainName(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[～~「」『』【】\s]/g, "");
}

const hasKana = (text: string) => /[ぁ-ゖァ-ヿー]/.test(text);

/**
 * 建一张「字面形式 → 考点」的查找表。
 * 单假名的考点（に／で／は……）到处都会命中，只有整段选区恰好是它时才算。
 */
export function buildPointLookup(points: PointListItem[]): LookupEntry[] {
  const seen = new Set<string>();
  const entries: LookupEntry[] = [];
  const add = (term: string, point: PointTerm) => {
    const key = plainName(term);
    // 手册名里的中文类别（「可能形」「与「気」相关的词组」）不是表达式：没有假名的不收
    if (!key || (!hasKana(key) && key.length > 1)) return;
    const dedupe = `${key}|${point.id}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    entries.push({ term: key, point });
  };
  for (const point of points) {
    const self: PointTerm = { id: point.id, name: point.name };
    for (const pattern of point.patterns ?? []) add(pattern, self);
    for (const alias of point.aliases ?? []) add(alias, self);
    add(point.name, self);
  }
  // 长形式优先：「ために」先于「ため」
  return entries.sort((a, b) => b.term.length - a.term.length || a.term.localeCompare(b.term));
}

/** 选区里出现的考点（去重，按命中最长的形式排序）。 */
export function findPointsInText(text: string, lookup: LookupEntry[]): PointTerm[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const found = new Map<string, PointTerm>();
  for (const entry of lookup) {
    if (entry.term.length === 1) {
      if (plainName(trimmed) !== entry.term) continue;
    } else if (!text.includes(entry.term)) {
      continue;
    }
    if (!found.has(entry.point.id)) found.set(entry.point.id, entry.point);
  }
  return [...found.values()];
}
