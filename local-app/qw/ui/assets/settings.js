const API_SETTINGS = "/api/settings/model";
const API_TEST = "/api/settings/model/test";

let dialog = null;
let view = null;
let busy = false;

function goLogin() {
  location.replace("/login");
}

function ensureButton() {
  if (document.querySelector(".chidoku-settings-btn")) return true;
  const header = document.querySelector("header");
  if (!header) return false;
  const backup = header.querySelector("button.backup-open");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "backup-open chidoku-settings-btn";
  button.textContent = "设置";
  button.setAttribute("aria-haspopup", "dialog");
  button.addEventListener("click", openDialog);
  if (backup && backup.parentNode) {
    backup.parentNode.insertBefore(button, backup);
  } else {
    const shell = header.querySelector(".shell");
    if (!shell) return false;
    shell.appendChild(button);
  }
  return true;
}

function mountWhenReady() {
  if (ensureButton()) return;
  const root = document.getElementById("root") || document.body;
  const observer = new MutationObserver(() => {
    if (ensureButton()) observer.disconnect();
  });
  observer.observe(root, { childList: true, subtree: true });
  window.addEventListener("load", ensureButton, { once: true });
}

function buildDialog() {
  const el = document.createElement("dialog");
  el.className = "backup settings-dialog";
  el.setAttribute("aria-labelledby", "settings-title");
  el.innerHTML = `
    <div class="settings-head">
      <h2 id="settings-title">设置</h2>
      <button type="button" class="settings-close" data-close aria-label="关闭设置">关闭</button>
    </div>
    <section class="settings-section">
      <h3>AI 模型配置</h3>
      <p class="settings-hint">用于「练习」中的 AI 辅助功能。未配置时，精读、知识库、收藏与其他本地功能仍可正常使用。密钥只保存在服务端，页面不会回显已保存的密钥。</p>
      <p class="settings-state" id="settings-state">正在读取当前配置…</p>
      <form id="model-form" autocomplete="off" novalidate>
        <label for="model-api-url">API Base URL 或完整聊天接口地址</label>
        <input id="model-api-url" name="apiUrl" type="url" inputmode="url" spellcheck="false" maxlength="500" placeholder="例如 https://api.openai.com/v1">
        <small>可填写 Base URL（自动补全 /chat/completions），也可直接填写完整的 .../chat/completions 地址。仅支持公网 HTTPS 地址。</small>
        <label for="model-api-key">API Key</label>
        <input id="model-api-key" name="apiKey" type="password" autocomplete="new-password" spellcheck="false" maxlength="500" placeholder="请输入 API Key">
        <small id="model-key-hint">尚未保存 API Key。</small>
        <label for="model-name">模型名称</label>
        <input id="model-name" name="model" type="text" spellcheck="false" maxlength="200" placeholder="例如 gpt-4o-mini / deepseek-chat">
        <div class="settings-actions">
          <button type="button" id="model-test">测试连接</button>
          <button type="submit" id="model-save" class="primary">保存配置</button>
        </div>
        <p id="model-message" class="settings-msg" role="status" aria-live="polite"></p>
      </form>
    </section>
    <section class="settings-section">
      <h3>账户</h3>
      <p class="settings-hint">当前为管理员会话。退出后需要重新输入管理员密码。</p>
      <div class="settings-actions">
        <button type="button" id="logout-btn">退出登录</button>
      </div>
    </section>
  `;
  const $ = (id) => el.querySelector(`#${id}`);
  el.querySelectorAll("[data-close]").forEach((btn) => btn.addEventListener("click", () => el.close()));
  $("model-form").addEventListener("submit", (event) => {
    event.preventDefault();
    saveConfig();
  });
  $("model-test").addEventListener("click", testConnection);
  $("logout-btn").addEventListener("click", logout);
  el.addEventListener("close", () => {
    const key = $("model-api-key");
    if (key) key.value = "";
    setMessage("", "");
  });
  return el;
}

function field(id) {
  return dialog ? dialog.querySelector(`#${id}`) : null;
}

function setMessage(text, kind) {
  const node = field("model-message");
  if (!node) return;
  node.textContent = text || "";
  node.classList.toggle("ok", kind === "ok");
  node.classList.toggle("error", kind === "error");
}

function setBusy(next) {
  busy = next;
  const saveBtn = field("model-save");
  const testBtn = field("model-test");
  if (saveBtn) saveBtn.disabled = next;
  if (testBtn) testBtn.disabled = next;
}

function updateView(data) {
  view = data || null;
  const state = field("settings-state");
  const keyInput = field("model-api-key");
  const keyHint = field("model-key-hint");
  if (!state) return;
  if (view && view.configured) {
    state.textContent = `当前状态：已配置 · 模型 ${view.model}${view.chatEndpoint ? ` · 接口 ${view.chatEndpoint}` : ""}`;
  } else {
    state.textContent = "当前状态：未配置 AI 模型（本地精读、知识库、收藏与练习记录可正常使用）";
  }
  const hasKey = Boolean(view && view.hasKey);
  if (keyInput) {
    keyInput.placeholder = hasKey ? "已保存（留空则保持不变）" : "请输入 API Key";
  }
  if (keyHint) {
    keyHint.textContent = hasKey
      ? "已保存 API Key（不会在页面回显）。仅修改模型名称或同一服务商下的路径时可留空；更换服务商或域名必须重新填写。"
      : "尚未保存 API Key。密钥仅通过已登录的服务端接口写入并加密保存。";
  }
}

async function api(path, options = {}) {
  const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) };
  return fetch(path, { credentials: "same-origin", cache: "no-store", ...options, headers });
}

async function loadConfig() {
  setBusy(true);
  setMessage("正在读取当前配置…", "");
  try {
    const response = await api(API_SETTINGS);
    if (response.status === 401) return goLogin();
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      setMessage(data?.error || "读取配置失败，请稍后重试。", "error");
      return;
    }
    const urlInput = field("model-api-url");
    const modelInput = field("model-name");
    const keyInput = field("model-api-key");
    if (urlInput) urlInput.value = data.apiUrl || "";
    if (modelInput) modelInput.value = data.model || "";
    if (keyInput) keyInput.value = "";
    updateView(data);
    setMessage("", "");
  } catch {
    setMessage("网络异常，无法读取配置。", "error");
  } finally {
    setBusy(false);
  }
}

function collectPayload() {
  const urlInput = field("model-api-url");
  const modelInput = field("model-name");
  const keyInput = field("model-api-key");
  const apiUrl = urlInput ? urlInput.value.trim() : "";
  const model = modelInput ? modelInput.value.trim() : "";
  const apiKey = keyInput ? keyInput.value.trim() : "";
  if (!apiUrl) {
    setMessage("请填写 API Base URL 或完整聊天接口地址。", "error");
    return null;
  }
  if (!model) {
    setMessage("请填写模型名称。", "error");
    return null;
  }
  const payload = { apiUrl, model };
  if (apiKey) payload.apiKey = apiKey;
  return payload;
}

async function saveConfig() {
  if (busy) return;
  const payload = collectPayload();
  if (!payload) return;
  setBusy(true);
  setMessage("正在保存…", "");
  try {
    const response = await api(API_SETTINGS, { method: "PUT", body: JSON.stringify(payload) });
    if (response.status === 401) return goLogin();
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      setMessage(data?.error || "保存失败，请稍后重试。", "error");
      return;
    }
    const keyInput = field("model-api-key");
    if (keyInput) keyInput.value = "";
    updateView(data);
    setMessage("已保存，即时生效。", "ok");
  } catch {
    setMessage("网络异常，保存失败。", "error");
  } finally {
    setBusy(false);
  }
}

async function testConnection() {
  if (busy) return;
  const payload = collectPayload();
  if (!payload) return;
  setBusy(true);
  setMessage("正在测试模型连接…", "");
  try {
    const response = await api(API_TEST, { method: "POST", body: JSON.stringify(payload) });
    if (response.status === 401) return goLogin();
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      setMessage(data?.error || "连接测试失败。", "error");
      return;
    }
    const latency = typeof data?.latencyMs === "number" ? `（${data.latencyMs} ms）` : "";
    setMessage(`连接成功${latency}。请记得点击「保存配置」使配置生效。`, "ok");
  } catch {
    setMessage("网络异常，无法测试连接。", "error");
  } finally {
    setBusy(false);
  }
}

async function logout() {
  try {
    await api("/api/auth/logout", { method: "POST", body: "{}" });
  } catch {
    // 忽略网络错误，直接回登录页
  }
  location.replace("/login");
}

function openDialog() {
  if (!dialog) dialog = buildDialog();
  if (!dialog.isConnected) document.body.appendChild(dialog);
  setMessage("", "");
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  loadConfig();
}

mountWhenReady();
