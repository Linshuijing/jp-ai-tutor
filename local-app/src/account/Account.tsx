import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { account, api, backupChanges, errorText, flush, importGuestProgress, profile, snapshot, subscribe } from "./store";
import "./account.css";

export const guestKey = "hiyori.guest";
export const identity = "BroadcastChannel" in window ? new BroadcastChannel("hiyori.identity") : null;
function announce() {
  identity?.postMessage("changed");
}
function Logo() {
  return <span className="hi-logo"><span aria-hidden="true">読</span>知読</span>;
}
function Target({ initial = "N2" }: { initial?: string }) {
  return <label>学习目标<select name="target" defaultValue={initial}>
    {["N5","N4","N3","N2","N1","203"].map(v => <option value={v} key={v}>{v === "203" ? "考研日语 203" : "JLPT " + v}</option>)}
  </select></label>;
}
function Password({ register }: { register: boolean }) {
  const [visible, setVisible] = useState(false);
  return <div className="hi-password"><label htmlFor="password">密码</label>
    <input name="password" id="password" autoComplete={register ? "new-password" : "current-password"}
      type={visible ? "text" : "password"} minLength={8} maxLength={128} placeholder={register ? "至少 8 个字符" : "请输入密码"} required />
    <button className="hi-link" type="button" onClick={() => setVisible(!visible)}>{visible ? "隐藏" : "显示"}</button>
  </div>;
}

export function SignIn({ failed, guest }: { failed: boolean; guest: () => void }) {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(failed ? "无法连接账户服务。请稍后重试，或先用游客模式。" : "");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(register ? "register" : "login", data);
      try { sessionStorage.removeItem(guestKey); } catch { /* 禁用浏览器存储 */ }
      announce();
      location.reload();
    } catch (err) { setError(errorText(err)); setBusy(false); }
  }
  return <main className="hi-gate">
    <section className="hi-card">
      <div className="hi-print">
        <Logo />
        <div className="hi-motto" lang="ja">一日、一文。</div>
        <div className="hi-imprint">日本語を読む<span>01　富士と湖</span></div>
      </div>
      <section className="hi-entry">
        <div className="hi-tabs">
          {["登录","注册"].map((label, i) => <button key={label} disabled={busy} aria-pressed={register === !!i}
            onClick={() => {setRegister(!!i); setError("");}}>{label}</button>)}
        </div>
        <h1>{register ? "创建学习账号" : "欢迎回来"}</h1>
        <p>{register ? "用同一个账号，在不同设备继续学习。" : "登录后，接着上次的进度读下去。"}</p>
        <form className="hi-form" onSubmit={submit}>
          <label>用户名<input name="username" autoComplete="username" required pattern="[a-zA-Z0-9_]{3,32}"
            title="请输入 3 至 32 位字母、数字或下划线" maxLength={32} placeholder={register ? "3–32 位字母、数字或下划线" : "请输入用户名"} /></label>
          <Password key={String(register)} register={register} />
          {register && <Target />}
          {error && <div role="alert">{error}</div>}
          <button className="hi-submit" disabled={busy}>{busy ? "请稍候…" : register ? "注册并开始学习" : "登录并继续"}<span aria-hidden="true">→</span></button>
        </form>
        <button className="hi-guest" disabled={busy} onClick={guest}>以游客身份进入</button>
        <small>游客记录仅保存在当前浏览器</small>
      </section>
    </section>
  </main>;
}

export function AccountBar({children}:{children?:React.ReactNode}) {
  const sync = useSyncExternalStore(subscribe, snapshot);
  const modal = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [updated, setUpdated] = useState(false);
  const user = account;
  useEffect(() => {
    if (sync.state === "error" && !modal.current?.open) modal.current?.showModal();
  }, [sync.state]);

  async function perform(job: () => Promise<void>) {
    setMessage("");
    setBusy(true);
    try { await job(); }
    catch (e) { setMessage(errorText(e)); }
    finally { setBusy(false); }
  }
  function signOut() {
    void perform(async () => {
      if (account) {
        await flush();
        await api("logout", {});
        announce();
      }
      try { sessionStorage.removeItem(guestKey); } catch { /* 禁用浏览器存储 */ }
      location.replace(location.pathname);
    });
  }
  function update(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void perform(async () => {
      await profile(String(data.get("nickname")), String(data.get("target")));
      setMessage("个人资料已保存。");
    });
  }
  function migrate() {
    void perform(async () => {
      const { importGuestNotes } = await import("../lib/notebook");
      const count = await importGuestNotes() + importGuestProgress();
      await flush();
      setConfirm(false);
      setUpdated(count > 0);
      setMessage(count ? "导入完成，刷新后查看新记录。" : "没有可导入的新记录。");
    });
  }
  return <>
    <div className="hi-bar">
      {children??<Logo />}
      <div className="hi-identity">
        <span className={"hi-sync " + sync.state} role="status">{user ? (sync.state === "error" ? "未同步" : sync.message) : "游客模式"}</span>
        {user ? <button className="hi-person" onClick={() => {setMessage("");setConfirm(false);modal.current?.showModal();}} aria-label="个人资料">
          <b>{Array.from(user.nickname)[0]}</b><span>{user.nickname}</span>⌄
        </button> : <button className="hi-person" onClick={signOut}>登录 / 注册</button>}
      </div>
    </div>
    {user && <dialog className="hi-dialog" ref={modal} aria-label="个人资料" onCancel={e => {
      if (busy) e.preventDefault();
      else if (updated) location.reload();
    }}>
      <div className="hi-dialog-head"><h2>个人资料</h2>
        <button className="hi-link" disabled={busy} onClick={() => updated ? location.reload() : modal.current?.close()}>关闭</button>
      </div>
      <p>用户名　{user.username}</p>
      {sync.state === "error" && <section className="hi-failure" role="alert">
        <p>{sync.message}</p>
        <button onClick={backupChanges}>导出当前记录</button>
        <button onClick={() => void perform(flush)}>重试保存</button>
        <button onClick={() => location.reload()}>重新加载</button>
      </section>}
      <form className="hi-form" onSubmit={update}>
        <label>昵称<input name="nickname" required maxLength={24} defaultValue={user.nickname} /></label>
        <Target initial={user.target} />
        <button className="hi-submit" disabled={busy}>保存资料</button>
      </form>
      {message && <p role="status">{message}</p>}
      <div className="hi-secondary">
        {updated ? <button className="hi-link" onClick={() => location.reload()}>刷新查看</button> :
          <button className="hi-link" disabled={busy} onClick={() => setConfirm(!confirm)}>导入本机游客记录</button>}
        <button className="hi-link" disabled={busy} onClick={signOut}>退出登录</button>
      </div>
      {confirm && <div className="hi-confirm">
        <p>请确认本机游客数据属于你。将导入笔记和图片、讲解、对话、练习和复习记录。已有笔记和分级题目按编号跳过，其他已有模块整项跳过。保留本机原件。</p>
        <button className="hi-submit" disabled={busy} onClick={migrate}>确认导入</button>
      </div>}
    </dialog>}
  </>;
}
