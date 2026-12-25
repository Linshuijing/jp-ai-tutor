import assert from "node:assert/strict";
import test from "node:test";

const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const { encodeQr, QR_MAX_BYTES } = await import(new URL("shared/qrcode.mjs", publishRoot));


/**
 * 回归基线：node-qrcode 以「字节模式 + 纠错 M + 指定掩码」生成的矩阵，按行展开后
 * 每 8 个模块压成 1 字节（高位在前）再转十六进制。逐模块比对可同时锁住
 * 数据编码、RS 纠错、分块交织、蛇形布点、格式信息与掩码。
 */
const FIXTURES = {
  short: {
    text: "x",
    version: 1,
    size: 21,
    masks: [
      "fe23fc14506e80bb7425dbacaec11507faafe00f00aa309226118dc22350c4692aaa006aa7f95df04fb8ba976dd211aea22304846fe8ab80",
      "fef3fc12d06eb4bb7485dba1aec17d07faafe00500a361288cbb189777fa6ecc7fff00400ffa08b04512ba423dd0bb2eb777042ecfedfe80",
      "fe43fc10906eb8bb7515dbaaaec15907faafe01c00be53e40ef203fac0dafc8aa49280649ff8d3d05c36baf4e5d6f22ebac104bc8fee9300",
      "fec3fc16506e82bb7515dba72ec12d07faafe01700b73a5c0ef22ecc1b6827eaa49280492bfb65105c36ba2f8dd59faebac1040a5fe84800",
      "fe83fc12906e96bb7565dbaeaec17907faafe01b008b97cf80cae0f4f9c28d4db8e3004713fa30504b2abab3fdd0caee94f904cd4feae280",
      "fe73fc16906eb8bb75d5dba2aec13907faafe0140082d675c9ee43fac0fa7e8c7fff00441ff8d3d04047ba74e5d0fa2e9777043e8fee9300",
      "fef3fc16906eb0bb74d5dbabaec12107faafe004009ff4bdc9ee4ade52e21f0c7fff004713fa41905047bae6add57c2e97770432bfecda00",
      "fe23fc11506e84bb7425dba6aec15d07faafe00b0096a50226119f8b0719e0f92aaa0078eff914d05fb8ba33fdd683ee822304cd4fe98f00",
    ],
  },
  url: {
    text: "https://5epepddl.qwenwork.host/handoff?token=0123456789abcdef0123456789abcdef",
    version: 5,
    size: 37,
    masks: [
      "fe4f75f3fc1445cfd06e8b080ebb74696225dbaebb332ec12e5db907faaaaaafe00c8a8b00aa36ae48908e2e50594dbb6333ff4009bb80a6673cc4f5d0a2467785ac01303cb99ad2dfd332011f4b548678525a68841089aeba82c8e0aca9cccce434256475ae2ef2893ce11abd9a50a6acbe6b58213f535ae3f2f330decb0d8cea8b2b54c5fd005141646ff8d92aeb704a93d919baf50d6fc5d28a630eaeb01186270452aedfafe8264ca580",
      "fe9a20a3fc12ef65506ebe5d5abb74c3c885dba3ee662ec144f71107faaaaaafe006202100a363fb192a2484faf3d8ee3666abeaa3112a03326991a0fa08ecdd2cf9546569f33078757967544a1e062cd2f8f0fdd145dcfa1028624a09fc9999b11e8fcedf077ba7dc69abb01730faf3f9eb3e0a8b95f9f076a7a6658a61a726402e7e0190f8007bebcc47fb8c7faa3040397313ba20583f95d020c9a42ea544d37304f804750fed7319f080",
      "fe2cfbcbfc10a641d06eb3eb80bb755181a5dba883d0aec160655907faaaaaafe01f04b300be552073e6a6cdde61838380bdc6ca31580e95e904277bb22c7e94094f8f08df21395ce7300ae29173b2ae9bdc62a6bcf3079730ba2b6e9f27f42f6a56ab5c9622cd7cb1df79b933a2b39e4f3053be09dcdd622dca10bee741356f64b8a56c26fb005f798463f957122af0591de11aba96835fa5d669ed366ea8f2081f046a4d519fee1eaf2b80",
      "feacfbcbfc167d2c506e888636bb755181a5dba5350baec116be3507faaaaaafe014690500b73896aa5ea6cdde61aeb55bd07178ea35b845e904277be841c84f662a39d3b281395ce730be39fcc56c65f66ab9e6bcf30796590cf00322b12f42dcd6ab5c96201e11070402948579de9e4f3053bbaf07b0d4db917d083d41356f64b3e8dafdfe8069a2ec57fb57122af052705711ba7b358fcdd669ed366ebe2965a904b120e74fee1eaf2b80",
      "feebe7bbfc129ea2506e9dd362bb752046b5dbacf217aec143eb6107faaaaaafe01818c2008b923c07cd28f53defa08db85e49d2409f12e2f575e0678acff0aceb7f6c86e7d0be4096f77b258d027120a33fec85b2cbe41828cbec72e83b85e8766e48d2aec0fd9f3fe7883e2fd374ef882c227d87e43eec0ec4285d685944a878cfb91de1ff007cf7bc43fbb49c2a104e01911dbad19f2fe5d0510eb86e86caeb91041b8a4defea6f683780",
      "fe1a20a3fc16ae61506eb3eb80bb75969dd5dba083d0aec100e75107faaaaaafe01724310082d520767761d1afa6838380bdc6eab3502e13326991a0ba0cfc9c294f8f08df26252d202c0ae29173b22c93fce0bdd145dcfb1038234e1f27f42f6a4ada9b8a52cd7cb1df7bb11320bbf3f9eb3e0e8bd4fde02dca10bee730f2731578a56c26fb007ffb8c43f98c7faa30413d6312ba16835fa5d1759cf16e88f2081f04e845711fed7319f080",
      "fe9a20a3fc169ea2506ebacf12bb74969dd5dba9a742aec11886d507faaaaaafe007e73d009ff1b23cbf61d1afa68aa712f4e2f2d2d63673326991a08acff0ace86b1d41fba6252d202c2e70d857224d15e4813dd145dcfbd334138d1bb5bd0bf84ada9b8a525f35954d3a370b413df3f9eb3e0d87e43eec3f83342caf30f273157aec48b4fa00679a0c5bfb8c7faa3051fe6f12bab2111f85d5759cf16e8c60413b0489c3697fed7319f080",
      "fe4f75f3fc11615d906e8f9a46bb74696225dba4f217aec167792907faaaaaafe00818c20096a4e76d008e2e50595ff247a1b7092d29c986673cc4f5f4300f53153e4814aef99ad2dfd37b258d0275a2ea1b7ee8841089ae28cbec72eee0e85ead34256475af0a60c0186588f4bec2a6acbe6b5a681bc113ead66179facb0d8cea8fb91de1ff005865f467f8d92aeb705e01911dba67444fd5d68a630eae9935146f04763c968fe8264ca580",
    ],
  },
};


function unpack(hex) {
  const cells = [];
  for (const byte of Buffer.from(hex, "hex")) {
    for (let i = 7; i >= 0; i -= 1) cells.push(((byte >>> i) & 1) === 1);
  }
  return cells;
}

const at = (qr, row, col) => qr.cells[row * qr.size + col];


/** 规范里的格式信息：纠错 M（00）+ 掩码，BCH(15,5) 后与 0x5412 异或 */
function expectedFormatBits(mask) {
  const data = mask; // 纠错等级 M 的两位是 00
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

/** 按规范位置把 15 位格式信息从矩阵里读回来 */
function readFormatBits(qr) {
  const { size } = qr;
  let bits = 0;
  const bit = (row, col, index) => {
    if (at(qr, row, col)) bits |= 1 << index;
  };
  for (let i = 0; i <= 5; i += 1) bit(i, 8, i);
  bit(7, 8, 6);
  bit(8, 8, 7);
  bit(8, 7, 8);
  for (let i = 9; i < 15; i += 1) bit(8, 14 - i, i);
  for (let i = 0; i < 8; i += 1) bit(8, size - 1 - i, i);
  for (let i = 8; i < 15; i += 1) bit(size - 15 + i, 8, i);
  return bits;
}


test("qrcode: 与参考实现逐模块一致（2 个样本 × 8 个掩码）", () => {
  for (const fixture of Object.values(FIXTURES)) {
    for (let mask = 0; mask < 8; mask += 1) {
      const qr = encodeQr(fixture.text, { mask });
      assert.equal(qr.version, fixture.version, `${fixture.text.slice(0, 12)} 版本`);
      assert.equal(qr.size, fixture.size, `${fixture.text.slice(0, 12)} 边长`);
      assert.equal(qr.mask, mask);
      const expected = unpack(fixture.masks[mask]);
      for (let i = 0; i < qr.size * qr.size; i += 1) {
        assert.equal(
          qr.cells[i],
          expected[i],
          `${fixture.text.slice(0, 12)} mask ${mask} 第 ${Math.floor(i / qr.size)} 行第 ${i % qr.size} 列`,
        );
      }
    }
  }
});


test("qrcode: 三个定位图形、分隔区、时序图形与固定深色模块", () => {
  for (const text of ["x", "https://5epepddl.qwenwork.host/handoff?token=0123456789abcdef0123456789abcdef"]) {
    const qr = encodeQr(text);
    const last = qr.size - 1;
    for (const [top, left] of [[0, 0], [0, last - 6], [last - 6, 0]]) {
      for (let r = -1; r <= 7; r += 1) {
        for (let c = -1; c <= 7; c += 1) {
          const row = top + r;
          const col = left + c;
          if (row < 0 || col < 0 || row > last || col > last) continue;
          if (r >= 0 && r <= 6 && c >= 0 && c <= 6) {
            const ring = r === 0 || r === 6 || c === 0 || c === 6;
            const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
            assert.equal(at(qr, row, col), ring || core, `定位图形 ${top},${left} 的 ${r},${c}`);
          } else {
            // 定位图形外一圈的分隔区必须是浅色
            assert.equal(at(qr, row, col), false, `分隔区 ${row},${col}`);
          }
        }
      }
    }
    // 时序图形：第 6 行/列从下标 8 起深浅交替
    for (let i = 8; i < qr.size - 8; i += 1) {
      assert.equal(at(qr, 6, i), i % 2 === 0, `时序行 ${i}`);
      assert.equal(at(qr, i, 6), i % 2 === 0, `时序列 ${i}`);
    }
    // 固定深色模块
    assert.equal(at(qr, qr.size - 8, 8), true);
  }
});


test("qrcode: 格式信息两处副本一致，且等于规范值", () => {
  for (let mask = 0; mask < 8; mask += 1) {
    const qr = encodeQr("x", { mask });
    assert.equal(readFormatBits(qr), expectedFormatBits(mask), `mask ${mask}`);
  }
  // 纠错 M + 掩码 0 的格式信息是规范里写死的 101010000010010
  assert.equal(expectedFormatBits(0), 0x5412);
});


test("qrcode: 版本按字节数挑选，UTF-8 按字节计长", () => {
  assert.equal(QR_MAX_BYTES, 213);
  assert.equal(encodeQr("a".repeat(14)).version, 1);
  assert.equal(encodeQr("a".repeat(15)).version, 2);
  // 6 个汉字 = 18 字节，版本 1 只装得下 14 字节
  assert.equal(encodeQr("手机扫码上传").version, 2);
  assert.equal(encodeQr("a".repeat(QR_MAX_BYTES)).version, 10);
});


test("qrcode: 返回结构自洽，自动掩码落在 0—7 且各掩码互不相同", () => {
  const url = "https://5epepddl.qwenwork.host/handoff?token=0123456789abcdef0123456789abcdef";
  const auto = encodeQr(url);
  assert.ok(Number.isInteger(auto.mask) && auto.mask >= 0 && auto.mask <= 7);
  assert.equal(auto.size, 17 + auto.version * 4);
  assert.equal(auto.cells.length, auto.size * auto.size);
  assert.ok(auto.cells.every((cell) => typeof cell === "boolean"));
  // 自动选出的掩码必须与显式指定同一掩码的结果一致
  assert.deepEqual(encodeQr(url, { mask: auto.mask }).cells, auto.cells);

  const fingerprints = new Set();
  for (let mask = 0; mask < 8; mask += 1) {
    const qr = encodeQr("x", { mask });
    fingerprints.add(qr.cells.map((cell) => (cell ? "1" : "0")).join(""));
  }
  assert.equal(fingerprints.size, 8);
});


test("qrcode: 空内容与超长内容报错", () => {
  assert.throws(() => encodeQr(""), /不能为空/);
  assert.throws(() => encodeQr("a".repeat(QR_MAX_BYTES + 1)), /过长/);
});
