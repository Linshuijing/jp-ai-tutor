import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9223;
const URL = "http://127.0.0.1:8082/";
const YEAR = process.env.YEAR ?? "2011";

const chrome = spawn(CHROME, [
  "--headless=new",
  "--disable-gpu",
  "--no-sandbox",
  `--remote-debugging-port=${PORT}`,
  "--window-size=1280,1400",
  URL,
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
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

await sleep(1200);

// 切到指定年份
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

// 点「完型」按钮
const clicked = await evaluate(`
  (() => {
    const btn = [...document.querySelectorAll('.section-chips .chip')].find(b => b.textContent.startsWith('完型'));
    if (!btn) return 'no-chip';
    if (btn.disabled) return 'disabled';
    btn.click();
    return 'clicked';
  })()
`);
await sleep(500);

// 展开题目区
await evaluate(`document.querySelector('details.quiz')?.setAttribute('open','')`);
await sleep(500);

const state = await evaluate(`
  (() => {
    const chips = [...document.querySelectorAll('.section-chips .chip')].map(b => b.textContent + (b.disabled?'(禁用)':''));
    const title = document.querySelector('article.paper h2')?.textContent;
    const quizCount = document.querySelectorAll('.quiz-item').length;
    const bodyLen = document.querySelector('.article-body')?.textContent.length ?? 0;
    return { chips, title, quizCount, bodyLen, url: location.href };
  })()
`);
console.log(JSON.stringify(state, null, 1));

const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
writeFileSync(`scripts/cloze/out/preview-cloze-${YEAR}.png`, Buffer.from(shot.result.data, "base64"));
console.log(`整页截图已保存 preview-cloze-${YEAR}.png`);

// 局部放大：工具栏 + 正文开头
const clipTop = await evaluate(`
  (() => { const r = document.querySelector('.toolbar').getBoundingClientRect();
    return { x: r.x - 8, y: r.y - 8, width: Math.min(r.width + 16, 1260), height: 260 }; })()
`);
const top = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...clipTop, scale: 2 } });
writeFileSync(`scripts/cloze/out/preview-toolbar-${YEAR}.png`, Buffer.from(top.result.data, "base64"));

// 局部放大：题目区前两题与第 13-14 题
const clipQuiz = await evaluate(`
  (() => { const r = (document.querySelector('.quiz')).getBoundingClientRect();
    return { x: r.x - 8 + window.scrollX, y: r.y - 8 + window.scrollY, width: Math.min(r.width + 16, 1260), height: 760 }; })()
`);
const quiz = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...clipQuiz, scale: 2 } });
writeFileSync(`scripts/cloze/out/preview-quiz-${YEAR}.png`, Buffer.from(quiz.result.data, "base64"));
console.log(`局部截图已保存 preview-toolbar-${YEAR}.png / preview-quiz-${YEAR}.png`);

ws.close();
chrome.kill();
process.exit(0);
