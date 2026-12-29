import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { rmSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.qw-pages/chidoku");

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function startMock(expectedKey) {
  const requests = [];
  let key = expectedKey;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body = null;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      body = null;
    }
    requests.push({ url: req.url, authorization: req.headers.authorization, body });
    if (req.headers.authorization !== `Bearer ${key}`) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "invalid api key" } }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        id: "mock",
        choices: [{ index: 0, message: { role: "assistant", content: Array.isArray(body?.messages?.[1]?.content) ? JSON.stringify({notes:[{title:'静か',category:'单词',pos:'形容动词',meaning:'安静',link:'unsafe'}]}) : body?.messages?.[0]?.content?.includes("仅使用本段语境") ? JSON.stringify({answer:"指车站。",quote:"駅"}) : '{"ok":true}' } }],
      })
    );
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        server,
        port,
        requests,
        url: `http://127.0.0.1:${port}/v1`,
        setKey(next) {
          key = next;
        },
      });
    });
  });
}

function startApp({ port, origin, secretsFile, dataFile }) {
  const child = spawn(process.execPath, ["start.mjs"], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      CHIDOKU_ORIGIN: origin,
      CHIDOKU_DEV: "1",
      CHIDOKU_SECRETS_FILE: secretsFile,
      CHIDOKU_LOCAL_DATA: dataFile,
      SUPABASE_URL: "",
      SUPABASE_ANON_KEY: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d.toString()));
  child.stderr.on("data", (d) => (output += d.toString()));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server start timeout\n" + output)), 15000);
    child.stdout.on("data", () => {
      if (output.includes("Chidoku v")) {
        clearTimeout(timer);
        resolve({ child, getOutput: () => output });
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (!output.includes("Chidoku v")) reject(new Error(`server exited ${code}\n${output}`));
    });
  });
}

async function waitHealth(origin) {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(origin + "/api/health");
      if (res.ok) return await res.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("health check timeout");
}

function originHeaders(origin, extra = {}) {
  return { Origin: origin, "Content-Type": "application/json", ...extra };
}

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie") || ""];
  const line = raw.find((v) => v.startsWith("chidoku_session="));
  assert.ok(line, "expected chidoku_session cookie");
  return line.split(";")[0];
}

test("知読 Chidoku v1.1 服务端安全与配置流程", async (t) => {
  const mock = await startMock("test-key-123");
  const mock2 = await startMock("new-key-456");
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const tmp = mkdtempSync(path.join(tmpdir(), "chidoku-test-"));
  t.after(() => rmSync(tmp,{recursive:true,force:true,maxRetries:5}));
  const setupToken = "test-setup-token-" + randomBytes(8).toString("hex");
  const secretsFile = path.join(tmp, "server-secrets.json");
  const dataFile = path.join(tmp, "state.json");
  writeFileSync(
    secretsFile,
    JSON.stringify({
      publicOrigin: origin,
      schemaName: "tenant_test",
      encKey: randomBytes(32).toString("base64"),
      setupTokenSha256: createHash("sha256").update(setupToken).digest("hex"),
    })
  );
  const app = await startApp({ port, origin, secretsFile, dataFile });
  let cookie = "";
  t.after(async () => {
    app.child.kill();
    mock.server.close();
    mock2.server.close();
  });

  await t.test("健康检查返回版本", async () => {
    const data = await waitHealth(origin);
    assert.equal(data.ok, true);
    assert.equal(data.version, "1.1");
    assert.match(data.buildId, /^[a-f0-9]{20}$/);
    const h = await fetch(origin + "/healthz");
    assert.equal(h.status, 200);
    assert.equal((await h.json()).version, "1.1");
  });

  await t.test("未初始化且未登录时无法访问受保护内容", async () => {
    const rootRes = await fetch(origin + "/", { redirect: "manual" });
    assert.equal(rootRes.status, 302);
    assert.equal(rootRes.headers.get("location"), "/setup");
    const loginRes = await fetch(origin + "/login", { redirect: "manual" });
    assert.equal(loginRes.headers.get("location"), "/setup");
    const setupPage = await fetch(origin + "/setup");
    assert.equal(setupPage.status, 200);
    assert.match(await setupPage.text(), /首次初始化/);

    for (const pathname of ["/api/settings/model", "/api/edition-practice", "/"]) {
      const res = await fetch(origin + pathname, { redirect: "manual" });
      if (pathname === "/") assert.equal(res.status, 302);
      else assert.equal(res.status, 401);
    }
    const postPractice = await fetch(origin + "/api/edition-practice", {
      method: "POST",
      headers: originHeaders(origin),
      body: JSON.stringify({ action: "ping" }),
    });
    assert.equal(postPractice.status, 401);
    const status = await (await fetch(origin + "/api/auth/status")).json();
    assert.deepEqual(status, { initialized: false, authenticated: false, version: "1.1" });
  });

  await t.test("首次初始化拒绝错误凭据与弱密码，正确凭据一次性成功", async () => {
    const wrong = await fetch(origin + "/api/auth/setup", {
      method: "POST",
      headers: originHeaders(origin),
      body: JSON.stringify({ code: "wrong", password: "correct-horse-battery" }),
    });
    assert.equal(wrong.status, 403);
    assert.equal((await wrong.json()).error, "初始化凭据无效。");

    const short = await fetch(origin + "/api/auth/setup", {
      method: "POST",
      headers: originHeaders(origin),
      body: JSON.stringify({ code: setupToken, password: "short" }),
    });
    assert.equal(short.status, 400);

    const crossSite = await fetch(origin + "/api/auth/setup", {
      method: "POST",
      headers: originHeaders("https://evil.example"),
      body: JSON.stringify({ code: setupToken, password: "correct-horse-battery" }),
    });
    assert.equal(crossSite.status, 403);

    const ok = await fetch(origin + "/api/auth/setup", {
      method: "POST",
      headers: originHeaders(origin),
      body: JSON.stringify({ code: setupToken, password: "correct-horse-battery" }),
    });
    assert.equal(ok.status, 200);
    const setCookie = ok.headers.getSetCookie().find((v) => v.startsWith("chidoku_session="));
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    cookie = cookieFrom(ok);

    const again = await fetch(origin + "/api/auth/setup", {
      method: "POST",
      headers: originHeaders(origin),
      body: JSON.stringify({ code: setupToken, password: "another-password-123" }),
    });
    assert.equal(again.status, 409);
    const state = JSON.parse(readFileSync(dataFile, "utf8"));
    assert.equal(state.admins.length, 1);
    assert.match(state.admins[0].passwordHash, /^scrypt\$/);
    assert.ok(!JSON.stringify(state).includes("correct-horse-battery"));
    assert.ok(!JSON.stringify(state).includes(setupToken));
  });

  await t.test("登录密码校验与会话 Cookie", async () => {
    const bad = await fetch(origin + "/api/auth/login", {
      method: "POST",
      headers: originHeaders(origin),
      body: JSON.stringify({ password: "wrong-password-xx" }),
    });
    assert.equal(bad.status, 401);
    const good = await fetch(origin + "/api/auth/login", {
      method: "POST",
      headers: originHeaders(origin),
      body: JSON.stringify({ password: "correct-horse-battery" }),
    });
    assert.equal(good.status, 200);
    cookie = cookieFrom(good);
    const status = await (await fetch(origin + "/api/auth/status", { headers: { Cookie: cookie } })).json();
    assert.equal(status.authenticated, true);
    const setupRedirect = await fetch(origin + "/setup", { headers: { Cookie: cookie }, redirect: "manual" });
    assert.equal(setupRedirect.status, 302);
    assert.equal(setupRedirect.headers.get("location"), "/login");
  });

  await t.test("登录后可访问首页、静态资源与设置接口，未配置 AI 时非 AI 功能可用", async () => {
    const page = await fetch(origin + "/", { headers: { Cookie: cookie } });
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /知読/);
    assert.match(html, /settings\.js/);
    assert.equal((await fetch(origin + "/assets/settings.js", { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await fetch(origin + html.match(/src="(\/assets\/reading-[\w-]+\.js)"/)[1], { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await fetch(origin + "/assets/settings.js", { redirect: "manual" })).status, 302);

    const settings = await (await fetch(origin + "/api/settings/model", { headers: { Cookie: cookie } })).json();
    assert.deepEqual(settings, {
      configured: false,
      apiUrl: "",
      chatEndpoint: "",
      model: "",
      hasKey: false,
      updatedAt: null,
    });
    const practice = await (await fetch(origin + "/api/edition-practice", { headers: { Cookie: cookie } })).json();
    assert.deepEqual(practice, { configured: false });
    const postPractice = await fetch(origin + "/api/edition-practice", {
      method: "POST",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ action: "ping" }),
    });
    assert.equal(postPractice.status, 503);
    assert.match((await postPractice.json()).error, /设置/);
    assert.equal(await (await fetch(origin + "/server-secrets.json", { headers: { Cookie: cookie } })).status, 404);
    assert.equal(await (await fetch(origin + "/start.mjs", { headers: { Cookie: cookie } })).status, 404);
  });

  await t.test("模型地址只允许公网 HTTPS，拒绝内网与跨站写入", async () => {
    for (const badUrl of [
      "http://api.openai.com/v1",
      "https://127.0.0.1/v1",
      "https://localhost/v1",
      "https://169.254.169.254/latest",
      "https://10.0.0.1/v1",
      "https://api.example.local/v1",
      "https://user:pass@api.openai.com/v1",
    ]) {
      const res = await fetch(origin + "/api/settings/model", {
        method: "PUT",
        headers: originHeaders(origin, { Cookie: cookie }),
        body: JSON.stringify({ apiUrl: badUrl, model: "m", apiKey: "k" }),
      });
      assert.equal(res.status, 400, badUrl);
      const data = await res.json();
      assert.ok(data.error, "error message expected");
    }
    const cross = await fetch(origin + "/api/settings/model", {
      method: "PUT",
      headers: originHeaders("https://evil.example", { Cookie: cookie }),
      body: JSON.stringify({ apiUrl: mock.url, model: "m", apiKey: "k" }),
    });
    assert.equal(cross.status, 403);
    const noKey = await fetch(origin + "/api/settings/model", {
      method: "PUT",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ apiUrl: mock.url, model: "mock-model" }),
    });
    assert.equal(noKey.status, 400);
    assert.match((await noKey.json()).error, /API Key/);
  });

  await t.test("保存模型配置、加密存储、测试连接与不泄露密钥", async () => {
    const saved = await fetch(origin + "/api/settings/model", {
      method: "PUT",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ apiUrl: mock.url, model: "mock-model", apiKey: "test-key-123" }),
    });
    assert.equal(saved.status, 200);
    const savedText = await saved.text();
    assert.ok(!savedText.includes("test-key-123"));
    const savedData = JSON.parse(savedText);
    assert.equal(savedData.configured, true);
    assert.equal(savedData.hasKey, true);
    assert.equal(savedData.model, "mock-model");
    assert.equal(savedData.apiUrl, mock.url);
    assert.equal(savedData.chatEndpoint, mock.url + "/chat/completions");

    const disk = readFileSync(dataFile, "utf8");
    assert.ok(!disk.includes("test-key-123"), "plaintext key must not be stored");
    assert.ok(disk.includes("keyCipher"));

    const pub = await (await fetch(origin + "/api/settings/model", { headers: { Cookie: cookie } })).json();
    assert.equal(pub.configured, true);
    assert.ok(!JSON.stringify(pub).includes("test-key-123"));
    assert.ok(!("apiKey" in pub));

    const testOk = await fetch(origin + "/api/settings/model/test", {
      method: "POST",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ apiUrl: mock.url, model: "mock-model" }),
    });
    assert.equal(testOk.status, 200);
    const testOkData = await testOk.json();
    assert.equal(testOkData.ok, true);
    assert.equal(typeof testOkData.latencyMs, "number");
    assert.ok(!JSON.stringify(testOkData).includes("test-key-123"));

    const testBad = await fetch(origin + "/api/settings/model/test", {
      method: "POST",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ apiUrl: mock.url, model: "mock-model", apiKey: "wrong-key-999" }),
    });
    assert.equal(testBad.status, 502);
    const badText = await testBad.text();
    assert.match(badText, /401/);
    assert.ok(!badText.includes("wrong-key-999"));
    assert.ok(!badText.includes("test-key-123"));
  });

  await t.test("修改模型名称留空密钥时保留原密钥且不发往新域名", async () => {
    const rename = await fetch(origin + "/api/settings/model", {
      method: "PUT",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ apiUrl: mock.url, model: "mock-model-v2" }),
    });
    assert.equal(rename.status, 200);
    assert.equal((await rename.json()).model, "mock-model-v2");
    const ping = await fetch(origin + "/api/edition-practice", {
      method: "POST",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ action: "ping" }),
    });
    assert.equal(ping.status, 200);
    assert.equal(mock.requests.at(-1).body.model, "mock-model-v2");
    assert.equal(mock.requests.at(-1).authorization, "Bearer test-key-123");

    const tutorBody = {action:'tutor', articleId:'rain', articleVersion:'1',
      raw:[{p:0,start:0,end:1,quote:'駅'}], question:'什么意思？', history:[]}
    const askTutor = body => fetch(origin+'/api/edition-practice', {
      method:'POST',headers:originHeaders(origin,{Cookie:cookie}), body:JSON.stringify(body)
    })
    const explanation=await askTutor(tutorBody)
    assert.equal(explanation.status,200)
    assert.deepEqual(await explanation.json(),{answer:'指车站。',quote:'駅'})
    const image='data:image/jpeg;base64,'+Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(22000),Buffer.from([255,217])]).toString('base64')
    const scan=images=>fetch(origin+'/api/edition-practice',{
     method:'POST',headers:originHeaders(origin,{Cookie:cookie,'X-Chidoku-Input':'images'}),
     body:JSON.stringify({action:'images',images,instruction:'只要单词'})
    })
    assert.equal((await askTutor({action:'images',images:[image],instruction:''})).status,413)
    const scanned=await scan([image])
    assert.equal(scanned.status,200)
    const result=await scanned.json()
    assert.equal(result.notes[0].title,'静か')
    assert.equal(result.notes[0].link,'')
    assert.equal(mock.requests.at(-1).body.messages[1].content[1].image_url.url,image)
    const imageCount=mock.requests.length
    assert.equal((await scan(['https://invalid.example/file'])).status,400)
    assert.equal((await scan(Array(5).fill(image))).status,400)
    assert.equal(mock.requests.length,imageCount)
    const prior=mock.requests.length
    assert.equal((await askTutor({...tutorBody,articleId:'n2-58'})).status,400)
    assert.equal(mock.requests.length,prior)
    const before = mock2.requests.length;
    const crossOrigin = await fetch(origin + "/api/settings/model", {
      method: "PUT",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ apiUrl: mock2.url, model: "mock-model-v2" }),
    });
    assert.equal(crossOrigin.status, 400);
    assert.match((await crossOrigin.json()).error, /重新填写/);
    assert.equal(mock2.requests.length, before);
    const stillOld = await (await fetch(origin + "/api/settings/model", { headers: { Cookie: cookie } })).json();
    assert.equal(stillOld.apiUrl, mock.url);
    const crossTest = await fetch(origin + "/api/settings/model/test", {
      method: "POST",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ apiUrl: mock2.url, model: "mock-model-v2" }),
    });
    assert.equal(crossTest.status, 400);
    assert.equal(mock2.requests.length, before);

    const moved = await fetch(origin + "/api/settings/model", {
      method: "PUT",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: JSON.stringify({ apiUrl: mock2.url, model: "mock-model-v2", apiKey: "new-key-456" }),
    });
    assert.equal(moved.status, 200);
    assert.equal(mock2.requests.length, before);
  });

  await t.test("退出登录后会话失效", async () => {
    const logout = await fetch(origin + "/api/auth/logout", {
      method: "POST",
      headers: originHeaders(origin, { Cookie: cookie }),
      body: "{}",
    });
    assert.equal(logout.status, 200);
    const denied = await fetch(origin + "/api/settings/model", { headers: { Cookie: cookie } });
    assert.equal(denied.status, 401);
    const page = await fetch(origin + "/", { headers: { Cookie: cookie }, redirect: "manual" });
    assert.equal(page.status, 302);
    assert.equal(page.headers.get("location"), "/login");
  });

  await t.test("重新登录后配置仍在（持久化）", async () => {
    const login = await fetch(origin + "/api/auth/login", {
      method: "POST",
      headers: originHeaders(origin),
      body: JSON.stringify({ password: "correct-horse-battery" }),
    });
    assert.equal(login.status, 200);
    cookie = cookieFrom(login);
    const cfg = await (await fetch(origin + "/api/settings/model", { headers: { Cookie: cookie } })).json();
    assert.equal(cfg.apiUrl, mock2.url);
    assert.equal(cfg.model, "mock-model-v2");
    assert.equal(cfg.configured, true);
  });

  await t.test("构建不包含机密文件或本机记录", () => {
    for (const file of ["server-secrets.json","SETUP_TOKEN.txt",".env",".local","vendor"]) {
      assert.equal(existsSync(path.join(root,file)),false)
    }
  })
})
