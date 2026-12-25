/**
 * 最小可用的二维码编码器（字节模式、UTF-8、纠错等级 M、版本 1—10）。
 *
 * 用途：笔记本「手机扫码上传」要在页面上直接画出二维码，而项目约束是
 * 零第三方运行时依赖，所以这里按 ISO/IEC 18004 实现一份纯函数版本：
 * 不依赖 DOM、不依赖 Node 专有 API，浏览器与测试共用。
 *
 * 只实现到版本 10（纠错 M 下可放 213 字节），足够放一条带 token 的上传链接。
 */

/** 纠错等级 M 的「每块纠错码字数」与「块数」，版本 1—10 */
const EC_M = [
  { ec: 10, blocks: [[1, 16]] },
  { ec: 16, blocks: [[1, 28]] },
  { ec: 26, blocks: [[1, 44]] },
  { ec: 18, blocks: [[2, 32]] },
  { ec: 24, blocks: [[2, 43]] },
  { ec: 16, blocks: [[4, 27]] },
  { ec: 18, blocks: [[4, 31]] },
  { ec: 22, blocks: [[2, 38], [2, 39]] },
  { ec: 22, blocks: [[3, 36], [2, 37]] },
  { ec: 26, blocks: [[4, 43], [1, 44]] },
];

/** 对齐图形中心坐标（版本 1 没有对齐图形） */
const ALIGNMENT = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

const MAX_VERSION = EC_M.length;
/** 纠错等级 M 在格式信息里的编码 */
const EC_LEVEL_BITS = 0b00;

// --- GF(256)：本原多项式 0x11D ---
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i += 1) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];

const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

/** 生成多项式 g(x)=∏(x+α^i)，系数按高次到低次排列，poly[0] === 1（x^degree 的系数） */
function generatorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

/** Reed-Solomon 余数：返回 degree 个纠错码字（高次在前），即 data·x^degree mod g(x) */
function rsRemainder(data, degree) {
  const gen = generatorPoly(degree);
  const result = new Array(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ result[0];
    result.shift();
    result.push(0);
    if (factor === 0) continue;
    for (let j = 0; j < degree; j += 1) result[j] ^= gfMul(gen[j + 1], factor);
  }
  return result;
}

/** 某个版本能装的字节数（字节模式，扣除模式指示与长度指示） */
function byteCapacity(version) {
  const spec = EC_M[version - 1];
  const dataCodewords = spec.blocks.reduce((sum, [count, size]) => sum + count * size, 0);
  const headerBits = 4 + (version < 10 ? 8 : 16);
  return Math.floor((dataCodewords * 8 - headerBits) / 8);
}

/** 数据码字：模式指示 + 长度 + 内容 + 结束符 + 填充 */
function encodeData(bytes, version) {
  const spec = EC_M[version - 1];
  const dataCodewords = spec.blocks.reduce((sum, [count, size]) => sum + count * size, 0);
  const bits = [];
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) push(byte, 8);
  const capacityBits = dataCodewords * 8;
  for (let i = 0; i < 4 && bits.length < capacityBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
    codewords.push(byte);
  }
  const pad = [0xec, 0x11];
  for (let i = 0; codewords.length < dataCodewords; i += 1) codewords.push(pad[i % 2]);
  return codewords;
}

/** 分块做纠错并按规范交织 */
function interleave(dataCodewords, version) {
  const spec = EC_M[version - 1];
  const blocks = [];
  let offset = 0;
  for (const [count, size] of spec.blocks) {
    for (let i = 0; i < count; i += 1) {
      const data = dataCodewords.slice(offset, offset + size);
      offset += size;
      blocks.push({ data, ec: rsRemainder(data, spec.ec) });
    }
  }
  const out = [];
  const maxData = Math.max(...blocks.map((block) => block.data.length));
  for (let i = 0; i < maxData; i += 1) {
    for (const block of blocks) if (i < block.data.length) out.push(block.data[i]);
  }
  for (let i = 0; i < spec.ec; i += 1) {
    for (const block of blocks) out.push(block.ec[i]);
  }
  return out;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** 格式信息：5 位数据 + BCH(15,5)，再与 0x5412 掩码 */
function formatBits(mask) {
  const data = (EC_LEVEL_BITS << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  return ((data << 10) | rem) ^ 0x5412;
}

/** 版本信息（版本 7 起）：6 位版本号 + BCH(18,6) */
function versionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  return (version << 12) | rem;
}

function buildMatrix(version, codewords) {
  const size = 17 + version * 4;
  /** null = 尚未写入；true/false = 模块颜色 */
  const modules = Array.from({ length: size }, () => new Array(size).fill(null));
  const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (row, col, dark, functional = true) => {
    if (row < 0 || col < 0 || row >= size || col >= size) return;
    modules[row][col] = dark;
    if (functional) isFunction[row][col] = true;
  };

  const placeFinder = (top, left) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const onRing = r === 0 || r === 6 || c === 0 || c === 6;
        const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        set(top + r, left + c, inOuter && (onRing || inCore));
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }

  const centers = ALIGNMENT[version - 1];
  for (const row of centers) {
    for (const col of centers) {
      const overlapsFinder =
        (row === centers[0] && col === centers[0]) ||
        (row === centers[0] && col === centers[centers.length - 1]) ||
        (row === centers[centers.length - 1] && col === centers[0]);
      if (overlapsFinder) continue;
      for (let r = -2; r <= 2; r += 1) {
        for (let c = -2; c <= 2; c += 1) {
          set(row + r, col + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
        }
      }
    }
  }

  // 固定为深色的模块 + 预留格式信息区
  set(size - 8, 8, true);
  for (let i = 0; i < 9; i += 1) {
    if (modules[8][i] === null) set(8, i, false);
    if (modules[i][8] === null) set(i, 8, false);
  }
  for (let i = 0; i < 8; i += 1) {
    if (modules[8][size - 1 - i] === null) set(8, size - 1 - i, false);
    if (modules[size - 1 - i][8] === null) set(size - 1 - i, 8, false);
  }

  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }

  // 数据区：自右下起两列一组、蛇形上下往返，跳过第 6 列
  let bitIndex = 7;
  let byteIndex = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (isFunction[row][c]) continue;
        let dark = false;
        if (byteIndex < codewords.length) dark = ((codewords[byteIndex] >>> bitIndex) & 1) === 1;
        bitIndex -= 1;
        if (bitIndex < 0) {
          byteIndex += 1;
          bitIndex = 7;
        }
        modules[row][c] = dark;
      }
    }
    upward = !upward;
  }

  return { size, modules, isFunction };
}

function penalty(modules, size) {
  let score = 0;
  const lineScore = (line) => {
    let total = 0;
    let run = 1;
    for (let i = 1; i < line.length; i += 1) {
      if (line[i] === line[i - 1]) {
        run += 1;
      } else {
        if (run >= 5) total += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) total += 3 + (run - 5);
    return total;
  };
  // 规则 1：行/列内连续 5 个以上同色
  for (let i = 0; i < size; i += 1) {
    score += lineScore(modules[i]);
    score += lineScore(modules.map((row) => row[i]));
  }
  // 规则 2：2×2 同色块
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) score += 3;
    }
  }
  // 规则 3：类似定位图形的 1:1:3:1:1（两侧各带 4 个浅色）
  const finderLike = (line) => {
    let hits = 0;
    for (let i = 0; i + 11 <= line.length; i += 1) {
      const slice = line.slice(i, i + 11).map((v) => (v ? 1 : 0)).join("");
      if (slice === "10111010000" || slice === "00001011101") hits += 1;
    }
    return hits;
  };
  for (let i = 0; i < size; i += 1) {
    score += finderLike(modules[i]) * 40;
    score += finderLike(modules.map((row) => row[i])) * 40;
  }
  // 规则 4：深色占比偏离 50%
  let dark = 0;
  for (let r = 0; r < size; r += 1) for (let c = 0; c < size; c += 1) if (modules[r][c]) dark += 1;
  const ratio = (dark * 100) / (size * size);
  const prev = Math.floor(ratio / 5) * 5;
  score += (Math.min(Math.abs(prev - 50), Math.abs(prev + 5 - 50)) / 5) * 10;
  return score;
}

function applyMask(matrix, mask) {
  const { size, modules, isFunction } = matrix;
  const out = modules.map((row) => row.slice());
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!isFunction[r][c] && MASKS[mask](r, c)) out[r][c] = !out[r][c];
    }
  }
  const bits = formatBits(mask);
  for (let i = 0; i < 15; i += 1) {
    const dark = ((bits >>> i) & 1) === 1;
    if (i < 6) out[i][8] = dark;
    else if (i < 8) out[i + 1][8] = dark;
    else out[size - 15 + i][8] = dark;
    if (i < 8) out[8][size - i - 1] = dark;
    else if (i < 9) out[8][15 - i - 1 + 1] = dark;
    else out[8][15 - i - 1] = dark;
  }
  return out;
}

/**
 * 把文本编码成二维码矩阵。
 *
 * @param {string} text 要编码的内容（按 UTF-8 字节处理）
 * @param {{mask?:number}} [options] mask 传入 0—7 时固定用该掩码（测试用），默认按罚分自动挑选
 * @returns {{version:number,size:number,cells:boolean[]}} cells 为按行展开的深色标记
 */
export function encodeQr(text, options = {}) {
  const bytes = Array.from(new TextEncoder().encode(String(text ?? "")));
  if (bytes.length === 0) throw new Error("二维码内容不能为空");
  let version = 1;
  while (version <= MAX_VERSION && bytes.length > byteCapacity(version)) version += 1;
  if (version > MAX_VERSION) {
    throw new Error(`二维码内容过长（${bytes.length} 字节，上限 ${byteCapacity(MAX_VERSION)} 字节）`);
  }

  const codewords = interleave(encodeData(bytes, version), version);
  const matrix = buildMatrix(version, codewords);
  if (Number.isInteger(options.mask) && options.mask >= 0 && options.mask < MASKS.length) {
    const forced = applyMask(matrix, options.mask);
    return {
      version,
      size: matrix.size,
      mask: options.mask,
      cells: forced.flat().map(Boolean),
    };
  }
  let best = null;
  for (let mask = 0; mask < MASKS.length; mask += 1) {
    const modules = applyMask(matrix, mask);
    const score = penalty(modules, matrix.size);
    if (!best || score < best.score) best = { mask, modules, score };
  }
  const cells = [];
  for (const row of best.modules) for (const cell of row) cells.push(Boolean(cell));
  return { version, size: matrix.size, mask: best.mask, cells };
}

/** 版本 1—10 在纠错等级 M 下能放下的最大字节数（测试与提示文案用） */
export const QR_MAX_BYTES = byteCapacity(MAX_VERSION);
