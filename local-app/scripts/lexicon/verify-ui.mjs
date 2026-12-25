// 用 CDP 驱动无头 Chrome 验证「划词翻译」卡片：切年份 → 选中单词 → 截图
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APP = process.env.APP_URL ?? "http://127.0.0.1:8099/";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9223;

const profile = await mkdtemp(join(tmpdir(), "cdp-jp203-"));
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1280,900",
    "about:blank",
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page");
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      /* 还没起来 */
    }
    await sleep(300);
  }
  throw new Error("Chrome 未就绪");
}

const ws = new WebSocket(await getWsUrl());
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
});

function send(method, params = {}) {
  const id = ++nextId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression) {
  const result = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? "evaluate 失败");
  }
  return result.result.value;
}

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1280,
  height: 900,
  deviceScaleFactor: 2,
  mobile: false,
});
await send("Page.navigate", { url: APP });
await sleep(2500);

// 切到 2020 年（划词只覆盖 2011—2026）
const switched = await evaluate(`
  (() => {
    const sel = document.querySelectorAll("select.picker")[0];
    if (!sel) return "no-select";
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
    setter.call(sel, "2020");
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return "ok";
  })()
`);
console.log("切换年份:", switched);
await sleep(1200);

const info = await evaluate(`
  (() => {
    const body = document.querySelector(".article-body");
    const toggle = document.querySelector(".lexicon-chip");
    return { bodyLen: body?.textContent.length ?? 0, chip: toggle?.textContent ?? null };
  })()
`);
console.log("页面状态:", JSON.stringify(info));

// 在正文里选中「弁当」所在的词，触发 selectionchange
const selection = await evaluate(`
  (() => {
    const body = document.querySelector(".article-body");
    const text = body.firstChild;
    const raw = text.data;
    // 找一个 2—4 字的实词片段：取正文第 20 个字符开始的一段，避开标点
    let start = -1;
    for (let i = 0; i < raw.length; i++) {
      if (/[\\u4e00-\\u9fff\\u3040-\\u30ff]/.test(raw[i]) && /[\\u4e00-\\u9fff\\u3040-\\u30ff]/.test(raw[i+1] ?? "")) { start = i; break; }
    }
    if (start < 0) return { error: "no-word" };
    let end = start + 3;
    while (end > start && /[\\u3000-\\u303f\\uff00-\\uff65\\s]/.test(raw[end - 1] ?? "")) end--;
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, end);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return { word: raw.slice(start, end), start, end };
  })()
`);
console.log("选区:", JSON.stringify(selection));
await sleep(600);

const card = await evaluate(`
  (() => {
    const el = document.querySelector(".word-pop");
    if (!el) return { found: false };
    const rect = el.getBoundingClientRect();
    return {
      found: true,
      text: el.innerText.replace(/\\n+/g, " / "),
      rect: { left: Math.round(rect.left), top: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) },
    };
  })()
`);
console.log("划词卡片:", JSON.stringify(card, null, 0));

const shot = await send("Page.captureScreenshot", { format: "png" });
await writeFile("D:/graduation/日语精读203/local-app/.cdp-word-pop.png", Buffer.from(shot.data, "base64"));

// 再测一个「长选区」：应不弹卡片（交给讲解本句）
const longSelection = await evaluate(`
  (() => {
    const body = document.querySelector(".article-body");
    const text = body.firstChild;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 60);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  })()
`);
await sleep(500);
const longCard = await evaluate(`!!document.querySelector(".word-pop")`);
console.log("长选区后是否仍显示卡片:", longCard, longSelection);

ws.close();
chrome.kill();
await sleep(500);
await rm(profile, { force: true, recursive: true }).catch(() => {});
