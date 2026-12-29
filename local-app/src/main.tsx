import { lazy, StrictMode, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./fuji/journey.css";
import "./fuji/gate.css";
document.documentElement.dataset.season=['winter','spring','summer','fall'][Math.floor(((new Date().getMonth()+1)%12)/3)]
document.documentElement.toggleAttribute('data-still',localStorage.getItem("fuji.still")==="1")
import { SignIn, guestKey, identity } from "./account/Account";
import { account, bootstrap, snapshot } from "./account/store";

const App = lazy(() => import("./App").then(module => ({ default: module.App })));
const root = createRoot(document.getElementById("root")!);
const loading = <div className="hi-loading" role="status">正在打开知読…</div>;

function Entry({ failed }: { failed: boolean }) {
  const [guest, setGuest] = useState(() => {
    try { return sessionStorage.getItem(guestKey) === "yes"; } catch { return false; }
  });
  if (!account && !guest) return <SignIn failed={failed} guest={() => {
    try { sessionStorage.setItem(guestKey, "yes"); } catch { /* 临时游客 */ }
    setGuest(true);
  }} />;
  return <Suspense fallback={loading}><App /></Suspense>;
}

if (identity) {
  identity.onmessage = () => {
    if (snapshot().state === "saved") location.replace(location.pathname);
  };
}
root.render(loading);
function show(failed: boolean) {
  root.render(<StrictMode><Entry failed={failed} /></StrictMode>);
}
bootstrap().then(() => show(false), () => show(true));
