/**
 * PDF 版面 → 视觉行 + 水平线段（下划线）提取。
 * 仅用于离线数据加工，运行期不加载。
 */
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import fs from "node:fs/promises";

const OPS = pdfjs.OPS;

const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function bboxOfCorners(m, x0, y0, x1, y1) {
  const pts = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** 全角计 1 个单位、半角计 0.5，用于在同一文本项内按比例切分字符。 */
function charUnits(s) {
  let u = 0;
  for (const ch of s) u += ch.codePointAt(0) < 0x2000 ? 0.5 : 1;
  return u || 1;
}

function charsOfItem(it) {
  const total = charUnits(it.str);
  const unit = it.width / total;
  const out = [];
  let x = it.transform[4];
  for (const ch of it.str) {
    const w = unit * (ch.codePointAt(0) < 0x2000 ? 0.5 : 1);
    out.push({ ch, x0: x, x1: x + w, y: it.transform[5], size: it.height });
    x += w;
  }
  return out;
}

export async function loadPdfLines(file) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await fs.readFile(file)), verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const [tc, ol] = await Promise.all([page.getTextContent(), page.getOperatorList()]);

    // --- 下划线：追踪 CTM，收集水平线段 / 细长矩形 ---
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    const segs = [];
    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i];
      const args = ol.argsArray[i];
      if (fn === OPS.save) stack.push(ctm.slice());
      else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
      else if (fn === OPS.transform) ctm = mul(ctm, args);
      else if (fn === OPS.paintFormXObjectBegin) {
        stack.push(ctm.slice());
        if (args?.[0]) ctm = mul(ctm, args[0]);
      } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
      else if (fn === OPS.constructPath) {
        const mm = args[1];
        if (!Array.isArray(mm) || mm.length !== 4) continue;
        const [x0, y0, x1, y1] = mm;
        const [ax, ay, bx, by] = bboxOfCorners(ctm, x0, y0, x1, y1);
        const w = bx - ax;
        const h = by - ay;
        if (w > 2 && h < 1.6) segs.push({ page: p, x0: ax, x1: bx, y: (ay + by) / 2 });
      }
    }

    // --- 文本行 ---
    const rows = new Map();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const key = Math.round(it.transform[5] * 2) / 2;
      if (!rows.has(key)) rows.set(key, { page: p, y: it.transform[5], items: [] });
      rows.get(key).items.push(it);
    }
    const lines = [...rows.values()]
      .sort((a, b) => b.y - a.y)
      .map((row) => {
        row.items.sort((a, b) => a.transform[4] - b.transform[4]);
        const chars = [];
        for (const it of row.items) chars.push(...charsOfItem(it));
        chars.sort((a, b) => a.x0 - b.x0);
        return {
          page: p,
          y: row.y,
          size: Math.max(...row.items.map((i) => i.height)),
          text: row.items.map((i) => i.str).join(""),
          chars,
        };
      })
      .filter((l) => l.text.trim());

    pages.push({ page: p, lines, segs: dedupeSegs(segs) });
  }
  await doc.destroy();
  return pages;
}

function dedupeSegs(segs) {
  const sorted = segs.slice().sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const out = [];
  for (const s of sorted) {
    const hit = out.find((o) => Math.abs(o.y - s.y) < 0.8 && Math.min(o.x1, s.x1) - Math.max(o.x0, s.x0) > -0.5);
    if (hit) {
      hit.x0 = Math.min(hit.x0, s.x0);
      hit.x1 = Math.max(hit.x1, s.x1);
    } else out.push({ ...s });
  }
  return out;
}

/** 判断线段是否落在某行文字的下方（基线下方 1～4pt）。 */
export function segLineIndex(line, seg) {
  return line.y - seg.y >= 0.5 && line.y - seg.y <= 4.5;
}
