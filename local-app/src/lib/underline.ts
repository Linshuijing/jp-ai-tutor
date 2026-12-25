/**
 * 正文划线切分：把段落按 underlines 区间拆成「普通 / 带下划线」片段。
 *
 * 约束：只切分、不插入任何字符，保证 DOM 文本与 paragraphs 逐字一致——
 * 选区偏移依赖 `Range.toString().length`，多一个空格都会让服务端校验失败。
 */

export interface Span {
  text: string;
  marked: boolean;
}

export interface UnderlineRange {
  start: number;
  end: number;
}

/** 按区间切分单段文本；区间互不重叠，越界部分自动裁掉。 */
export function splitUnderlines(text: string, ranges: UnderlineRange[]): Span[] {
  if (!ranges.length) return [{ text, marked: false }];
  const sorted = ranges
    .map((r) => ({ start: Math.max(0, r.start), end: Math.min(text.length, r.end) }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);

  const out: Span[] = [];
  let cursor = 0;
  for (const r of sorted) {
    if (r.start < cursor) continue; // 理论上不会出现：上游已合并重叠
    if (r.start > cursor) out.push({ text: text.slice(cursor, r.start), marked: false });
    out.push({ text: text.slice(r.start, r.end), marked: true });
    cursor = r.end;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), marked: false });
  return out;
}
