#!/usr/bin/env node
/**
 * 题目区划选与对话抽屉的端到端冒烟验证（CDP 无头 Chrome）。
 *
 * 前提：本机有 Chrome，且已 npm run build 生成 .qw-pages/publish。
 * 脚本会自己起一个不读 .env 的服务实例（publish 目录），因此模型调用返回 503，
 * 用来验证「请求已通过选区校验、只差模型密钥」。
 *
 * 用法：node scripts/reading/preview.mjs
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PUBLISH_DIR = ".qw-pages/publish";
const APP_PORT = 8099;
const CDP_PORT = 9224;
const URL = `http://127.0.0.1:${APP_PORT}/`;
const YEAR = process.env.YEAR ?? "2020";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, ["server.mjs"], {
  cwd: PUBLISH_DIR,
  env: { ...process.env, PORT: String(APP_PORT) },
  stdio: "ignore",
});

for (let i = 0; i < 60; i++) {
  try {
    await fetch(`${URL}healthz`);
    break;
  } catch {
    await sleep(150);
  }
}

const chrome = spawn(CHROME, [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  `--remote-debugging-port=${CDP_PORT}`,
  "--window-size=1280,1400",
  URL,
]);

async function getTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      /* 还没起来 */
    }
    await sleep(250);
  }
  throw new Error("Chrome 调试端口未就绪");
}

const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));

let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const myId = ++id;
    pending.set(myId, resolve);
    ws.send(JSON.stringify({ id: myId, method, params }));
  });

const evaluate = async (expression) => {
  const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  return res.result?.result?.value;
};

const shot = async (name, clipSelector, height = 900, full = false) => {
  const clip = clipSelector
    ? await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(clipSelector)});
        if (!el) return null; const r = el.getBoundingClientRect();
        return { x: Math.max(0, r.x - 8), y: Math.max(0, r.y - 8 + window.scrollY), width: Math.min(r.width + 16, 1260), height: ${height} }; })()`)
    : null;
  const res = await send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: full,
    ...(clip ? { clip: { ...clip, scale: 1 } } : {}),
  });
  writeFileSync(`scripts/reading/out/${name}.png`, Buffer.from(res.result.data, "base64"));
};

const selectYearAndReading = async () => {
  await evaluate(`
    (() => {
      const sel = document.querySelectorAll('select.picker')[0];
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, '${YEAR}');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return sel.value;
    })()
  `);
  await sleep(400);
  await evaluate(`
    (() => {
      const btn = [...document.querySelectorAll('.section-chips .chip')].find(b => b.textContent.startsWith('阅读'));
      if (btn && !btn.disabled) btn.click();
      return Boolean(btn);
    })()
  `);
  await sleep(400);
};

await sleep(1500);
await selectYearAndReading();

// 展开题目区
await evaluate(`document.querySelector('[data-testid="quiz-toggle"]')?.click()`);
await sleep(400);

const quizState = await evaluate(`
  (() => {
    const items = document.querySelectorAll('.quiz-item');
    const first = items[0];
    return {
      title: document.querySelector('article.paper h2')?.textContent,
      quizCount: items.length,
      firstStem: first?.querySelector('.quiz-stem')?.textContent,
      bodyLen: document.querySelector('.article-body')?.textContent.length ?? 0,
    };
  })()
`);
console.log("题目区：", JSON.stringify(quizState, null, 1));

// 在题目区做一次程序化选区（第 1 题题干）
const selected = await evaluate(`
  (() => {
    const first = document.querySelectorAll('.quiz-item')[0];
    const spans = first.querySelectorAll('.quiz-stem span[data-base]');
    const stem = spans[spans.length - 1];
    const range = document.createRange();
    range.selectNodeContents(stem);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    return { text: stem.textContent, base: Number(stem.dataset.base) };
  })()
`);
await sleep(500);

const fabState = await evaluate(`
  (() => {
    const fab = document.querySelector('[data-testid="explain-fab"]');
    return fab ? { preview: fab.querySelector('.sel-preview')?.textContent } : null;
  })()
`);
console.log("选区：", JSON.stringify(selected));
console.log("浮动按钮：", JSON.stringify(fabState));

if (!fabState) throw new Error("题目区划选后未出现「讲解本句」按钮");

await evaluate(`document.querySelector('.quiz-item')?.scrollIntoView({ block: 'center' })`);
await sleep(400);
await shot("preview-quiz-selection");

// 点击讲解：无密钥环境应返回 MODEL_NOT_CONFIGURED（说明偏移校验已通过）
await evaluate(`document.querySelector('[data-testid="explain-fab"]').click()`);
await sleep(2500);
const explainState = await evaluate(`
  (() => {
    const err = document.querySelector('.result-panel .error-box');
    return err ? err.textContent : document.querySelector('[data-testid="result-panel"]') ? 'success' : 'none';
  })()
`);
console.log("讲解请求结果：", explainState);

// 打开对话抽屉
await evaluate(`document.querySelector('[data-testid="chat-fab"]').click()`);
await sleep(400);
const dockState = await evaluate(`
  (() => {
    const dock = document.querySelector('.chat-dock');
    if (!dock) return null;
    const style = getComputedStyle(dock);
    return { display: style.display, width: style.width, height: style.height, badge: dock.querySelector('.chat-badge')?.textContent };
  })()
`);
console.log("对话抽屉：", JSON.stringify(dockState));

// 发一条消息（无密钥 → 失败提示），并检查是否落盘
await evaluate(`
  (() => {
    const ta = document.querySelector('.chat-input textarea');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, '这句话的主语是什么？');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()
`);
await sleep(200);
await evaluate(`document.querySelector('.chat-input .btn')?.click()`);
await sleep(2500);

const chatState = await evaluate(`
  (() => {
    const dock = document.querySelector('.chat-dock');
    return {
      messages: dock.querySelectorAll('.chat-msg').length,
      error: dock.querySelector('.chat-error')?.textContent ?? null,
      stored: Object.keys(JSON.parse(localStorage.getItem('jp203.chat.v1') ?? '{"byArticle":{}}').byArticle).length,
    };
  })()
`);
console.log("对话状态：", JSON.stringify(chatState, null, 1));

await shot("preview-chat-desktop");

// 刷新后按文章恢复
await send("Page.reload");
await sleep(1500);
await selectYearAndReading();
await evaluate(`document.querySelector('[data-testid="chat-fab"]').click()`);
await sleep(400);
const restored = await evaluate(`
  (() => {
    const dock = document.querySelector('.chat-dock');
    return {
      messages: dock?.querySelectorAll('.chat-msg').length ?? 0,
      first: dock?.querySelector('.chat-msg .chat-bubble')?.textContent?.slice(0, 30) ?? null,
    };
  })()
`);
console.log("刷新后恢复：", JSON.stringify(restored));

// 移动端视口
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(500);
await shot("preview-chat-mobile");
await send("Emulation.clearDeviceMetricsOverride");

ws.close();
chrome.kill();
server.kill();
process.exit(0);
