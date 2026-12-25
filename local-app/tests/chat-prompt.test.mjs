import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createServer as createPortProbe } from "node:net";
import { fileURLToPath } from "node:url";
import test from "node:test";


const appRoot = fileURLToPath(new URL("../", import.meta.url));
const { explainText } = await import(new URL("../shared/explain-text.mjs", import.meta.url));


async function openPort() {
  const probe = createPortProbe();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const address = probe.address();
  await new Promise((resolve, reject) => probe.close((error) => (error ? reject(error) : resolve())));
  if (!address || typeof address === "string") throw new Error("无法分配测试端口");
  return address.port;
}


async function waitFor(url, child, readLog) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`服务端提前退出：\n${readLog()}`);
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {
      // 尚未监听
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new Error(`服务端未就绪：\n${readLog()}`);
}


test("chat prompt: 选区偏移以 ⟦ ⟧ 标出，重复假名也不需要用户再次指明", async () => {
  let captured = null;
  let log = "";
  let child = null;

  const model = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    captured = JSON.parse(raw);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        choices: [
          {
            message: { content: "这里的「に」表示动作涉及的对象。" },
            finish_reason: "stop",
          },
        ],
      }),
    );
  });

  const modelPort = await openPort();
  await new Promise((resolve, reject) => {
    model.once("error", reject);
    model.listen(modelPort, "127.0.0.1", resolve);
  });

  try {
    const appPort = await openPort();
    child = spawn(process.execPath, ["server.mjs"], {
      cwd: appRoot,
      env: {
        ...process.env,
        BIND_HOST: "127.0.0.1",
        PORT: String(appPort),
        MODEL_API_URL: `http://127.0.0.1:${modelPort}/v1/chat/completions`,
        MODEL_NAME: "mock-model",
        MODEL_API_KEY: "mock-key",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (chunk) => (log += chunk));
    child.stderr.on("data", (chunk) => (log += chunk));

    const base = `http://127.0.0.1:${appPort}`;
    await waitFor(`${base}/healthz`, child, () => log);

    const articles = (await (await fetch(`${base}/api/articles`)).json()).articles;
    const article = articles.find((item) => item.id === "203-2015-reading-04");
    assert.ok(article, "缺少截图对应的 2015 年阅读第四篇");

    const full = explainText(article);
    const at = full.indexOf("否定する彼女に") + "否定する彼女".length;
    assert.ok(at >= "否定する彼女".length, "原文中找不到「否定する彼女に」");
    const focus = { start: at, end: at + 1 };
    assert.equal(full.slice(focus.start, focus.end), "に");

    const chat = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        articleId: article.id,
        messages: [{ role: "user", content: "「に」\n在这里的用法是什么？" }],
        focus,
      }),
    });
    assert.equal(chat.status, 200, `${await chat.text()}\n${log}`);
    assert.ok(captured, "模型接口没有收到请求");

    const system = captured.messages.find((message) => message.role === "system")?.content ?? "";
    assert.match(system, /否定する彼女⟦に⟧、間違いを/, "定位片段必须框住「彼女に」中的那一处");
    assert.ok(system.includes("【当前关注所在句】"), "缺少完整所在句");
    assert.ok(system.includes("不得要求用户再次指明位置"), "缺少禁止反问的硬性规则");
    assert.ok(system.includes("【本轮焦点】"), "缺少本轮焦点声明");
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("close", resolve));
    }
    await new Promise((resolve) => model.close(resolve));
  }
});
