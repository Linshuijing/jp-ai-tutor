/**
 * PDF structure JSON → 视觉行的公共工具。
 *
 * 这些函数从 scripts/cloze/extract.mjs 原样抽出，供完型与阅读两套提取脚本共用；
 * 修改这里会同时影响两套产物，改动后必须重跑两边并比对产物差异。
 */

// ---------------------------------------------------------------------------
// 文本归一化
// ---------------------------------------------------------------------------

export const FULLWIDTH_ALNUM = /[０-９Ａ-Ｚａ-ｚ]/g;

export function toHalfWidth(s) {
  return s.replace(FULLWIDTH_ALNUM, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

/** 定向归一化：去掉提取噪声，但不做 NFKC（NFKC 会破坏全角括号与序号）。 */
export function normalize(s) {
  let t = s;
  t = t.replace(/\\\(/g, "（").replace(/\\\)/g, "）"); // Cambria Math 括号映射错乱
  // 括号内数字：兼容「（ 3 ）」「（ 1 1 ）」「(3)」等写法
  t = t.replace(/[（(]\s*((?:\d\s*)+)[）)]/g, (_, digits) => `（${digits.replace(/\s+/g, "")}）`);
  t = t.replace(/\(\s+([^)]*?)\s*\)/g, "($1)"); // 半角括号内空格：( ら) → (ら)
  t = toHalfWidth(t); // ０→0、Ａ→A
  t = t.replace(/([^\x00-\x7F])[ \t\u3000]+(?=[^\x00-\x7F])/g, "$1"); // 汉字/假名之间空格
  t = t.replace(/[ \t]*([·・])[ \t]*/g, "$1"); // 中点号两侧空格：7月· 8月 → 7月·8月
  t = t.replace(/[ \t]+(?=[、。，．・）」』])/g, ""); // 标点前空格
  t = t.replace(/(?<=[「『（])[ \t]+/g, ""); // 括号后空格
  t = t.replace(/[ \t]{2,}/g, " "); // 连续 ASCII 空格压缩
  return t.trim();
}

// ---------------------------------------------------------------------------
// structure JSON → 视觉行
// ---------------------------------------------------------------------------

export const WATERMARK = /考研日语课程咨询|获取更多日语|xuexi-?1688|添加微信/;

export function collectParagraphs(root) {
  const out = [];
  (function walk(node) {
    if (!node || typeof node !== "object") return;
    if (node.type === "paragraph" && node.text) {
      const box = node.source?.box;
      if (box) {
        const size = node.runs?.[0]?.size_points ?? 10;
        out.push({ page: node.source.page, x: box.x, y: box.y, size, text: node.text });
      }
    }
    for (const key of Object.keys(node)) {
      const v = node[key];
      if (Array.isArray(v)) v.forEach((child) => walk(child));
      else if (v && typeof v === "object") walk(v);
    }
  })(root);
  return out;
}

/** 同一页、y 相差 ≤ 3pt 的碎片属于同一视觉行；行内按 x 升序拼接。 */
export function toVisualLines(paras) {
  const sorted = paras
    .filter((p) => !WATERMARK.test(p.text))
    .sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);

  const lines = [];
  for (const p of sorted) {
    const last = lines[lines.length - 1];
    if (last && last.page === p.page && Math.abs(last.y - p.y) <= 3) {
      last.parts.push(p);
    } else {
      lines.push({ page: p.page, y: p.y, parts: [p] });
    }
  }
  return lines.map((l) => {
    l.parts.sort((a, b) => a.x - b.x);
    return {
      page: l.page,
      y: l.y,
      x: l.parts[0].x,
      size: Math.max(...l.parts.map((p) => p.size)),
      text: l.parts.map((p) => p.text).join(""),
    };
  });
}

// ---------------------------------------------------------------------------
// 选项标记
// ---------------------------------------------------------------------------

export const OPTION_MARK = /[［\[]\s*([A-DＡ-Ｄ])\s*[］\]]/g;
