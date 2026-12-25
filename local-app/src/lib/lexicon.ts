/**
 * 划词词表（本地查表，不调用模型）
 *
 * 数据来源：`data/lexicon.json`，由 `scripts/lexicon/build.mjs` 在构建期生成：
 * kuromoji 做形态素分析（分词 / 辞书形 / 读音 / 词性），模型只补中文释义。
 *
 * 运行时策略：不做分词，直接对选区做「最长匹配」扫表。
 * 原因：浏览器内置的 Intl.Segmenter 对短文（划词往往只有 2—5 个字）切分不可靠，
 * 例如「食べた」会被切成「食 / べた」；而词表里的键是 kuromoji 产出的规范词形，
 * 最长匹配能稳定还原文中真实的词边界，且不需要额外下载分词词典。
 */

export interface LexiconEntry {
  /** 辞书形（动词、形容词已还原为基本形） */
  lemma: string;
  /** 平假名读音（片假名词为片假名），可能为空 */
  reading: string;
  /** 词性：名詞 / 動詞 / 助詞 … */
  pos: string;
  /** 中文释义 */
  zh: string;
}

export interface LexiconHit {
  /** 命中的完整词形；开启上下文消歧时可能包含选区外的字（如选「こばれる」命中「はこば」） */
  surface: string;
  /** 命中词条，未收录为 null */
  entry: LexiconEntry | null;
  /** 命中词形相对选区起点的字符区间；负数表示用到选区前的字 */
  start: number;
  end: number;
}

/** 选区两侧的同句文本：用于纠正「少选了前一个假名」造成的误切分 */
export interface LexiconContext {
  before?: string;
  after?: string;
}

interface RawEntry {
  r?: string;
  p?: string;
  z?: string;
  f?: string[];
}

interface RawLexicon {
  version?: number;
  range?: [number, number];
  entries: Record<string, RawEntry>;
}

export interface Lexicon {
  range: [number, number];
  /** 词条数：用于统计快照的语料指纹 */
  size: number;
  lookup(word: string): LexiconEntry | null;
  /** 对一段选区做最长匹配，返回至多 limit 个词形；传入同句上下文可修正跨边界误切分 */
  scan(text: string, limit?: number, context?: LexiconContext): LexiconHit[];
  /**
   * 选区里第一个命中词条：整体精确命中优先，其次按同句上下文扫表。
   * 「食べた」这类词表只收录了词干的形式，只有扫表才能拿到辞书形。
   */
  entryOf(text: string, context?: LexiconContext): LexiconEntry | null;
  /** 选区里第一个命中词的全部词形（辞书形 + 活用形，长的在前），用于「历年出现」检索 */
  formsOf(text: string, context?: LexiconContext): string[];
}

/** 单次「划词」允许的最大字符数：超过这个长度视为划句，交给「讲解本句」 */
export const MAX_WORD_CHARS = 24;
/** 划词结果最多展示几个词，超过视为短语 */
export const MAX_WORD_TOKENS = 4;

/**
 * 词表数据版本，必须与 data/lexicon.json 的 version 一致（tests/lexicon.test.mjs 会校验）。
 * 作为查询参数拼进 /api/lexicon：词表重建后 +1，浏览器才会绕过旧的 max-age 缓存拿到新词条。
 */
export const LEXICON_VERSION = "3";

const normalize = (value: string) => value.normalize("NFC").trim();

function build(raw: RawLexicon): Lexicon {
  const byLemma = new Map<string, LexiconEntry>();
  /** 活用形 → 辞书形（如 食べ → 食べる） */
  const formToLemma = new Map<string, string>();
  /** 所有可匹配的表层形（辞书形 + 活用形） */
  const surfaces = new Set<string>();

  for (const [lemma, value] of Object.entries(raw.entries ?? {})) {
    const entry: LexiconEntry = {
      lemma,
      reading: value.r ?? "",
      pos: value.p ?? "",
      zh: value.z ?? "",
    };
    byLemma.set(lemma, entry);
    surfaces.add(lemma);
    for (const form of value.f ?? []) {
      const key = normalize(form);
      if (!key) continue;
      surfaces.add(key);
      if (!formToLemma.has(key)) formToLemma.set(key, lemma);
    }
  }

  let maxLength = 1;
  for (const key of surfaces) maxLength = Math.max(maxLength, key.length);
  maxLength = Math.min(maxLength, 12);

  const lookup = (word: string, next = ""): LexiconEntry | null => {
    const key = normalize(word);
    if (!key) return null;
    const direct = byLemma.get(key);
    const inflected = formToLemma.get(key);
    // 词形撞车：如「ふけ」既是名词（头皮屑）又是 ふける 的连用形。
    // 后面跟着 て/た/で/だ 时按动词活用形理解，否则「気がふけていけない」会被译成头皮屑。
    if (direct && inflected && inflected !== key && /^[てたでだ]/.test(next)) {
      return byLemma.get(inflected) ?? direct;
    }
    if (direct) return direct;
    return inflected ? byLemma.get(inflected) ?? null : null;
  };

  /**
   * 在「选区 + 两侧同句上下文」上做最长匹配，只保留与选区有交集的命中。
   *
   * 为什么需要上下文：用户常少选开头一个假名（「はこばれる」只划到「こばれる」）。
   * 只看选区时「こ」会先命中名词「孩子」，再拆出「ば / れる」；
   * 把前面的「は」放回去后能命中「はこば」（はこぶ 的活用形），拆分成「はこば / れる」。
   */
  const scan = (text: string, limit = MAX_WORD_TOKENS + 1, context?: LexiconContext): LexiconHit[] => {
    const before = context?.before ?? "";
    const after = context?.after ?? "";
    const full = before + text + after;
    const base = before.length;
    const selectionEnd = base + text.length;
    const hits: LexiconHit[] = [];
    let cursor = 0;
    while (cursor < selectionEnd && hits.length < limit) {
      let matched: string | null = null;
      const longest = Math.min(maxLength, full.length - cursor);
      // 从最长开始试探：长词优先，避免「取」抢走「取り組む」
      for (let length = longest; length >= 1; length -= 1) {
        const candidate = full.slice(cursor, cursor + length);
        if (surfaces.has(candidate)) {
          matched = candidate;
          break;
        }
      }
      if (matched) {
        const start = cursor - base;
        const end = cursor + matched.length - base;
        // 动词连用形后的「てい」是 て＋い（〜ている/〜ていく），不是名词「体」
        if (matched === "てい" && hits.length > 0) {
          const prev = hits[hits.length - 1];
          if (prev.entry?.pos === "動詞" && prev.end + base === cursor) {
            if (end > 0 && start < text.length) {
              hits.push({ surface: "て", entry: byLemma.get("て") ?? null, start, end: start + 1 });
            }
            cursor += 2;
            continue;
          }
        }
        // 「のみなのだ」：这里的 のみ 是 の＋身，不是助词「のみ」，跳过让「身」命中
        if (matched === "のみ" && cursor === base - 1 && text.startsWith("みなのだ")) {
          cursor += 1;
          continue;
        }
        // 「…の身なのだ」：みな 会被最长匹配成「皆」，实际是 身＋な＋の＋だ（2017 阅读二实例）
        if (matched === "みな" && full[cursor - 1] === "の" && full.slice(cursor + 2, cursor + 4) === "のだ") {
          if (end > 0 && start < text.length) {
            hits.push({ surface: "み", entry: byLemma.get("身") ?? null, start, end: start + 1 });
          }
          cursor += 1;
          continue;
        }
        // 上下文里的词只有与选区相交才展示，避免弹卡片塞进整句的词
        if (end > 0 && start < text.length) {
          hits.push({
            surface: matched,
            entry: lookup(matched, full[cursor + matched.length] ?? ""),
            start,
            end,
          });
        }
        cursor += matched.length;
      } else {
        cursor += 1; // 标点、数字、未收录片段直接跳过
      }
    }
    return hits;
  };

  /**
   * 选区里第一个命中词条。
   * 先按整体做精确查表：补算旧笔记时只有标题、没有同句上下文，
   * 走 scan 会把「こばれる」误切成「こ」；整体命中则结果与上下文无关。
   * 但词表只收了部分活用形（「食べた」只有词干「食べ」），所以精确不中时仍要扫表。
   */
  const entryOf = (text: string, context?: LexiconContext): LexiconEntry | null =>
    lookup(normalize(text)) ?? scan(text, 1, context)[0]?.entry ?? null;

  const formsOf = (text: string, context?: LexiconContext): string[] => {
    const entry = entryOf(text, context);
    if (!entry) return [];
    const forms = [entry.lemma, ...(raw.entries[entry.lemma]?.f ?? [])]
      .map((form) => normalize(form))
      .filter((form) => form.length > 0);
    // 长词形在前：检索时长优先占位，避免「食べ」盖住「食べさせられた」
    return [...new Set(forms)].sort((a, b) => b.length - a.length || a.localeCompare(b));
  };

  return { range: raw.range ?? [2011, 2026], size: byLemma.size, lookup, scan, entryOf, formsOf };
}

let pending: Promise<Lexicon | null> | null = null;

/** 词表只加载一次；失败时静默降级（划词功能不可用，其余功能不受影响） */
export function loadLexicon(): Promise<Lexicon | null> {
  if (!pending) {
    pending = fetch(`/api/lexicon?v=${LEXICON_VERSION}`)
      .then(async (res) => {
        if (!res.ok) return null;
        const raw = (await res.json()) as RawLexicon;
        return raw && raw.entries ? build(raw) : null;
      })
      .catch(() => null);
  }
  return pending;
}
