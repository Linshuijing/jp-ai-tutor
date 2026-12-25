import assert from "node:assert/strict";
import test from "node:test";

const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const {
  HANDOFF_MAX_IMAGES,
  HANDOFF_MAX_IMAGE_CHARS,
  HANDOFF_MAX_SESSIONS,
  HANDOFF_MAX_UPLOAD_IMAGES,
  HANDOFF_TTL_MS,
  createHandoffStore,
  isValidHandoffToken,
  normalizeHandoffImages,
} = await import(new URL("shared/handoff.mjs", publishRoot));


const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
const TOKEN = "0123456789abcdef0123456789abcdef";


test("handoff: token 必须是 16—64 位十六进制", () => {
  assert.equal(isValidHandoffToken(TOKEN), true);
  assert.equal(isValidHandoffToken(TOKEN.toUpperCase()), true);
  assert.equal(isValidHandoffToken("a".repeat(16)), true);
  assert.equal(isValidHandoffToken("a".repeat(64)), true);
  assert.equal(isValidHandoffToken("a".repeat(15)), false);
  assert.equal(isValidHandoffToken("a".repeat(65)), false);
  assert.equal(isValidHandoffToken("../../etc/passwd"), false);
  assert.equal(isValidHandoffToken(""), false);
  assert.equal(isValidHandoffToken(null), false);
  assert.equal(isValidHandoffToken(123), false);
});


test("handoff: 手机端上传的图片必须是非空的 data URL 数组", () => {
  assert.deepEqual(normalizeHandoffImages([]).error?.code, "INVALID_REQUEST");
  assert.deepEqual(normalizeHandoffImages(undefined).error?.code, "INVALID_REQUEST");
  assert.deepEqual(normalizeHandoffImages("nope").error?.code, "INVALID_REQUEST");
  assert.deepEqual(normalizeHandoffImages([{ dataUrl: "not-an-image" }]).error?.code, "INVALID_REQUEST");
  assert.deepEqual(normalizeHandoffImages([{ dataUrl: "data:text/html;base64,PHNjcmlwdD4=" }]).error?.code, "INVALID_REQUEST");
  assert.deepEqual(
    normalizeHandoffImages([{ dataUrl: `data:image/png;base64,${"A".repeat(HANDOFF_MAX_IMAGE_CHARS)}` }]).error?.code,
    "INVALID_REQUEST",
  );
  assert.deepEqual(
    normalizeHandoffImages(Array.from({ length: HANDOFF_MAX_UPLOAD_IMAGES + 1 }, () => ({ dataUrl: PNG }))).error?.code,
    "INVALID_REQUEST",
  );

  // 纯字符串与对象两种写法都接受；文件名去掉控制字符并截断
  const { images } = normalizeHandoffImages([
    PNG,
    { name: ` 讲义\u0000\n${"x".repeat(200)}`, dataUrl: PNG },
  ]);
  assert.equal(images.length, 2);
  assert.equal(images[0].name, "手机图片");
  assert.equal(images[0].dataUrl, PNG);
  assert.ok(!/[\u0000-\u001f]/.test(images[1].name));
  assert.ok(images[1].name.length <= 80);
});


test("handoff: 会话只活在内存里 —— 取走即删、到期即删、关闭即删", () => {
  let current = 1_000_000;
  const store = createHandoffStore({ now: () => current, ttlMs: 1000, maxSessions: 2 });
  const session = store.create(TOKEN);
  assert.deepEqual(session, { token: TOKEN, createdAt: current, expiresAt: current + 1000 });
  assert.equal(store.has(TOKEN), true);
  assert.equal(store.size, 1);

  const added = store.add(TOKEN, [{ name: "手机图片", dataUrl: PNG }]);
  assert.deepEqual(added, { accepted: 1, pending: 1, expiresAt: current + 1000 });
  // peek 只看状态，不取走
  assert.deepEqual(store.peek(TOKEN), { expiresAt: current + 1000, pending: 1 });

  const drained = store.drain(TOKEN);
  assert.equal(drained.images.length, 1);
  assert.equal(drained.images[0].dataUrl, PNG);
  assert.equal(drained.images[0].name, "手机图片");
  assert.ok(drained.images[0].id.length > 0);
  // 取走后服务端不再持有这张图
  assert.equal(store.drain(TOKEN).images.length, 0);
  assert.equal(store.peek(TOKEN).pending, 0);

  // 累计张数超限：拒收且不影响已有会话
  const full = store.add(TOKEN, Array.from({ length: HANDOFF_MAX_IMAGES + 1 }, () => ({ name: "手机图片", dataUrl: PNG })));
  assert.equal(full.error?.code, "HANDOFF_FULL");
  assert.equal(store.peek(TOKEN).pending, 0);

  // 未知 token 一律是 null（接口据此回 404）
  assert.equal(store.add("f".repeat(32), [{ name: "x", dataUrl: PNG }]), null);
  assert.equal(store.drain("f".repeat(32)), null);
  assert.equal(store.peek("f".repeat(32)), null);
  assert.equal(store.has("f".repeat(32)), false);

  // 到期即删
  current += 1001;
  assert.equal(store.has(TOKEN), false);
  assert.equal(store.add(TOKEN, [{ name: "x", dataUrl: PNG }]), null);
  assert.equal(store.drain(TOKEN), null);
  assert.equal(store.size, 0);
});


test("handoff: 关闭会话后手机端再发就是失效；会话总数有上限", () => {
  const store = createHandoffStore({ maxSessions: 2 });
  assert.ok(store.create("a".repeat(32)));
  assert.ok(store.create("b".repeat(32)));
  assert.equal(store.create("c".repeat(32)), null);

  assert.equal(store.close("a".repeat(32)), true);
  assert.equal(store.close("a".repeat(32)), false);
  assert.equal(store.has("a".repeat(32)), false);
  assert.ok(store.create("c".repeat(32)));
});


test("handoff: 默认值符合约定（10 分钟、最多 12 张、全局 100 个会话）", () => {
  assert.equal(HANDOFF_TTL_MS, 10 * 60 * 1000);
  assert.equal(HANDOFF_MAX_IMAGES, 12);
  assert.equal(HANDOFF_MAX_UPLOAD_IMAGES, 6);
  assert.equal(HANDOFF_MAX_SESSIONS, 100);
});
