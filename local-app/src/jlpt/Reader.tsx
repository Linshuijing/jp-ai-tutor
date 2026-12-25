import { useEffect, useRef, useState } from "react";
import { lookup, type Lesson } from "../../shared/jlpt.mjs";
import type { Analysis, ExplainResponse, Selection } from "../types";
import AnalysisView from "../components/AnalysisView";
import type { Progress } from "./review.mjs";

interface Props {
  lesson: Lesson;
  progress: Progress;
  mark: (id: string) => void;
  modelConfigured: boolean | null;
  practice: (kind?: string) => void;
  train: (id:string) => void;
}

export function Reader({ lesson, progress, mark, modelConfigured, practice, train }: Props) {
  const body = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<Selection>();
  const [analysis, setAnalysis] = useState<Analysis>();
  const [status, setStatus] = useState("");
  const request = useRef<AbortController>();
  const hits = selection ? lookup(lesson, selection.start, selection.end) : [];
  const visible = selection ? hits : lesson.points;

  function select(next?: Selection) {
    request.current?.abort();
    setAnalysis(undefined);
    setStatus("");
    setSelection(next);
  }

  useEffect(() => {
    function capture() {
      const el = body.current;
      const sel = window.getSelection();
      if (!el || !sel?.rangeCount || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      if (!el.contains(range.commonAncestorContainer)) return;
      const prefix = range.cloneRange();
      prefix.selectNodeContents(el);
      prefix.setEnd(range.startContainer, range.startOffset);
      const raw = range.toString();
      const text = raw.trim();
      const start = prefix.toString().length + raw.indexOf(text);
      if (text) select({ text, start, end: start + text.length });
    }
    document.addEventListener("selectionchange", capture);
    return () => {
      request.current?.abort();
      document.removeEventListener("selectionchange", capture);
    };
  }, []);

  async function explain() {
    if (!selection) return;
    const controller = new AbortController();
    request.current = controller;
    setStatus("正在讲解…");
    try {
      const response = await fetch("/api/explain", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articleId: lesson.id, selection }), signal: controller.signal,
      });
      const data: ExplainResponse = await response.json();
      if (!response.ok || "error" in data) throw new Error();
      if (!controller.signal.aborted) {
        setAnalysis(data.analysis);
        setStatus("");
      }
    } catch {
      if (!controller.signal.aborted) setStatus("AI 暂不可用，可先查看下方的课文注释。");
    }
  }

  return <>
    <div className="jr-caption">{lesson.topic} · {lesson.text.replace(/\s/g, "").length} 字</div>
    <h2 lang="ja">{lesson.title}</h2>
    <div ref={body} className="jr-body" lang="ja" tabIndex={0}>{lesson.text}</div>
    <div className="jr-row jr-actions">
      <button className="primary" onClick={() => practice()}>篇后练习 · {lesson.points.length + 2} 题</button>
      <button onClick={() => practice("听力")}>听力练习</button>
    </div>
    {selection ? <section className="jr-selection">
      <div className="jr-row"><b>选区讲解</b><button onClick={() => select()}>清除选区</button></div>
      <p lang="ja">{selection.text}</p>
      {modelConfigured === false ? <small>未配置 AI 模型，已切换为本地检索。</small>
        : !analysis && <button disabled={status === "正在讲解…"} onClick={explain}>AI 讲解选区</button>}
      {status && <p role="status">{status}</p>}
      {analysis && <AnalysisView variant="compact" analysis={analysis} selectionText={selection.text} />}
    </section> : <p className="jr-hint">划选日文查看同句注释或请求 AI 讲解。标记生词后，可在复习页集中练习。</p>}
    <h3>{selection ? "本地检索 · 本篇注释" : "词汇与语法"} <small>{visible.length} 项</small></h3>
    {!visible.length && <p>这句话暂无配套注释。清除选区可查看全篇知识点。</p>}
    {visible.map(point => <div className="jr-point" key={point.id}>
      <div className="jr-row">
        <b lang="ja">{point.term}</b>
        <small>{point.reading || "语法"}</small>
        {selection && <small>{hits.find(h => h.id === point.id)?.direct ? "选区" : "同句"}</small>}
        <button onClick={()=>train(point.id)}>练一练</button>
        <button aria-pressed={!!progress[point.id]?.marked} onClick={() => mark(point.id)}>
          {progress[point.id]?.marked ? "已标记" : "标记复习"}
        </button>
      </div>
      <div>{point.meaning}</div>
      {point.note && <small>{point.note}</small>}
      {point.kind === "语法" && <div><small>{point.reference
        ? <a href={point.reference.url} target="_blank" rel="noreferrer">{point.reference.label} ↗</a>
        : "随文补充"}</small></div>}
      <details><summary>查看原句</summary><p lang="ja">{point.example}</p></details>
    </div>)}
  </>;
}
