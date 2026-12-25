import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { dialogOpen, writeDraft } from "./data";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult(event: { results: SpeechRecognitionResultList }): void;
  onerror(event: { error: string }): void;
  onend(): void;
};
type VoiceWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
const speech = window as VoiceWindow;
const Recognizer = speech.SpeechRecognition || speech.webkitSpeechRecognition;

function punctuate(text: string) {
  return text.trim().replace(/([^，。？！、：；…,.?!])$/, "$1。");
}

export default function Dictation({ id, answer, mock, submit, busy, hasNext }: {
  id: string; answer: string; mock: boolean; submit: (advance?: boolean) => void; busy: boolean; hasNext: boolean;
}) {
  const current = useRef<Recognition>();
  const input = useRef<HTMLTextAreaElement>(null);
  const [phase, setPhase] = useState<"idle" | "listening" | "stopping">("idle");
  const [notice, setNotice] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [undo, setUndo] = useState("");
  const active = phase !== "idle";
  const canSubmit = !mock && !busy && !active && !!answer.trim() && answer.length <= 1500;
  const save = (text: string) => writeDraft(id, text, mock);
  useLayoutEffect(() => () => {
    const r = current.current;
    current.current = undefined;
    r?.abort();
  }, []);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(timer);
  }, [active]);

  function start(replace = false) {
    if (current.current || !Recognizer) return;
    const base = replace ? "" : answer;
    if (replace) setUndo(answer);
    setNotice("");
    setSeconds(0);
    const r = new Recognizer();
    current.current = r;
    r.lang = "zh-CN";
    r.continuous = true;
    r.interimResults = true;
    let last = "";
    r.onresult = event => {
      if (current.current !== r) return;
      let text = "";
      for (const result of Array.from(event.results)) {
        const fragment = result[0].transcript.trim();
        text += result.isFinal && fragment ? punctuate(fragment) : fragment;
      }
      if (text) {
        last = text;
        save((base ? punctuate(base) : "") + text);
      }
    };
    function finish() {
      if (current.current !== r) return;
      if (last) save((base ? punctuate(base) : "") + punctuate(last));
      current.current = undefined;
      setPhase("idle");
    }
    r.onerror = ({ error }) => {
      if (current.current !== r) return;
      const reason: Record<string, string> = {
        "not-allowed": "请在地址栏允许使用麦克风。",
        "audio-capture": "找不到可用的麦克风。",
        "no-speech": "未听到语音，请再试一次。",
        network: "浏览器语音服务连接失败。",
      };
      setNotice((reason[error] || "转写已中断。") + "也可点输入框后按 Win + H 听写。");
      finish();
    };
    r.onend = finish;
    try {
      r.start();
      setPhase("listening");
    } catch {
      current.current = undefined;
      setNotice("语音服务启动失败，可点击输入框后按 Win + H。");
    }
  }
  useEffect(() => {
    if (phase !== "stopping") return;
    const r = current.current;
    const timer = setTimeout(() => {
      if (!r || current.current !== r) return;
      r.onend();
      r.abort();
      setNotice("转写等待超时，已保留识别到的文字，请核对。");
    }, 5000);
    return () => clearTimeout(timer);
  }, [phase]);
  function toggle() {
    if (!Recognizer) return input.current?.focus();
    if (!current.current) start();
    else if (phase === "listening") {
      setPhase("stopping");
      current.current.stop();
    }
  }
  useLayoutEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.repeat || e.isComposing || dialogOpen()) return;
      if (e.altKey && e.code === "KeyM") {
        e.preventDefault();
        toggle();
      }
      if (e.ctrlKey && e.key === "Enter" && canSubmit) {
        e.preventDefault();
        submit(e.shiftKey && hasNext);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  return <>
    <div className="sp-row">
      <label htmlFor="sp-text"><b>我的译文</b></label>
      <small aria-live="polite">{active ? "普通话转写中 · " + seconds + " 秒" : answer.length + " 字"}</small>
    </div>
    <textarea id="sp-text" ref={input} rows={4} value={answer} maxLength={1500} readOnly={active}
      onChange={e => save(e.target.value)} placeholder={Recognizer ? "点击下方「开始口述」，也可在这里输入译文…" : "输入译文或使用键盘听写…"} />
    <div className="sp-row">
      {Recognizer && <button className={active ? "sp-record" : "sp-ink"} onClick={toggle}
        disabled={phase === "stopping"}>{active ? "暂停口述" : answer ? "继续口述" : "开始口述"}</button>}
      {Recognizer && answer && <button disabled={active} onClick={() => start(true)}>重录</button>}
      {answer && <button disabled={active} onClick={() => { setUndo(answer); save(""); }}>清空</button>}
      {undo && !active && <button onClick={() => { save(undo); setUndo(""); }}>恢复原文</button>}
      {!mock && <button disabled={!canSubmit}
        className="sp-primary sp-right" onClick={() => submit()}>{busy ? "评分中…" : "AI 评分"}</button>}
      {!mock && hasNext && <button disabled={!canSubmit} title="Ctrl + Shift + Enter"
        onClick={() => submit(true)}>评分并下一题 →</button>}
    </div>
    {answer.length > 1500 && <p role="alert">请将译文缩短到 1500 字以内。</p>}
    <small role="status">{notice || (Recognizer
      ? "Alt + M 口述或暂停 · 评分前请核对转写，也可点输入框按 Win + H 听写"
      : "浏览器未提供语音识别。点击输入框后按 Win + H 或使用手机键盘听写。")}</small>
  </>;
}
