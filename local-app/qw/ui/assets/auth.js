const mode = document.body.dataset.mode === "setup" ? "setup" : "login";
const form = document.getElementById("auth-form");
const submit = document.getElementById("submit");
const message = document.getElementById("message");
const password = document.getElementById("password");

function setMessage(text, ok = false) {
  if (!message) return;
  message.textContent = text;
  message.classList.toggle("ok", ok);
}

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!password) return;
  const pwd = password.value;
  let payload;
  if (mode === "setup") {
    const code = document.getElementById("setup-code")?.value || "";
    const confirm = document.getElementById("password-confirm")?.value || "";
    if (!code.trim()) return setMessage("请填写一次性初始化凭据。");
    if (pwd.length < 12) return setMessage("管理员密码至少需要 12 位。");
    if (pwd !== confirm) return setMessage("两次输入的管理员密码不一致。");
    payload = { code: code.trim(), password: pwd };
  } else {
    if (!pwd) return setMessage("请输入管理员密码。");
    payload = { password: pwd };
  }
  submit.disabled = true;
  setMessage("");
  try {
    const response = await fetch(`/api/auth/${mode === "setup" ? "setup" : "login"}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (response.ok) {
      setMessage(mode === "setup" ? "初始化完成，正在进入…" : "登录成功，正在进入…", true);
      location.replace("/");
      return;
    }
    if (response.status === 409 && mode === "setup") {
      setMessage("管理员已经初始化，正在跳转登录…");
      setTimeout(() => location.replace("/login"), 1200);
      return;
    }
    setMessage(data?.error || "操作失败，请稍后重试。");
  } catch {
    setMessage("网络异常，请检查连接后重试。");
  } finally {
    submit.disabled = false;
  }
});
