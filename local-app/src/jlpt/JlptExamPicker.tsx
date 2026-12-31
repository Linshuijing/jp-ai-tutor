import { useEffect, useMemo, useState } from "react";
import type { Article } from "../types";
import "./exam-picker.css";
import { ReadingReview } from "./ReadingTraining";
import { articleStatusLabel } from "./article-status";
import { DataAuditCard } from "./DataAuditCard";

type Exam = {
  id: string;
  level: "N1" | "N2" | "N3";
  year: number;
  month: number;
  title: string;
  pages: number;
  path: string;
};
type Api = { exams: Exam[] };

export default function JlptExamPicker({
  units,
  current,
  onRead,
}: {
  units: Article[];
  current: Article | null;
  onRead: (a: Article) => void;
}) {
  const initial = current?.readingKind ? current.exam : "";

  const [exams, setExams] = useState<Exam[]>([]);
  const initialLevel = current?.id.startsWith("jlpt-n1-") ? "N1" : current?.id.startsWith("jlpt-n3-") ? "N3" : "N2";
  const [level, setLevel] = useState<Exam["level"]>(initialLevel);
  const [year, setYear] = useState(Number(initial.slice(0, 4)) || 2012);
  const [id, setId] = useState(initial ? initialLevel + "-" + initial : "");
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  useEffect(() => {
    fetch("/api/jlpt-exams")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((x: Api) => setExams(x.exams))
      .catch(() => setError("试卷目录加载失败"));
  }, []);
  const years = useMemo(
    () =>
      [
        ...new Set(exams.filter((x) => x.level === level).map((x) => x.year)),
      ].sort((a, b) => b - a),
    [exams, level],
  );
  const choices = exams.filter(
    (x) => x.level === level && (!year || x.year === year),
  );
  const selected = exams.find((x) => x.id === id);
  useEffect(() => {
    if (years.length && year && !years.includes(year)) setYear(years[0]);
  }, [years, year]);
  useEffect(() => {
    if (choices.length && !choices.some((x) => x.id === id))
      setId(choices[0]?.id || "");
  }, [choices, id]);
  const group = units.filter((a) =>
    a.id.startsWith("jlpt-" + level.toLowerCase() + "-"),
  );
  const passages = group.filter((a) => level + "-" + a.exam === id);
  useEffect(() => {
    if (!id || passages.length) return;
    const controller = new AbortController();
    setText("正在加载原文…");
    fetch("/api/jlpt-exams/" + encodeURIComponent(id), {
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((x) => {
        if (!controller.signal.aborted) setText(x.markdown);
      })
      .catch(() => {
        if (!controller.signal.aborted) setText("原文加载失败");
      });
    return () => controller.abort();
  }, [id, passages.length]);
  return (
    <main className="jlpt-exam-picker">
      <header>
        <h1>JLPT 真题精读</h1>
        <p>选择等级、年份和场次，按篇精读或限时作答。</p>
      </header>
      {error && <p role="alert">{error}</p>}
      <div className="jlpt-filters">
        <label>
          等级
          <select
            value={level}
            onChange={(e) => {
              setLevel(e.target.value as Exam["level"]);
              setYear(e.target.value === "N2" ? 2012 : 0);
            }}
          >
            <option>N2</option>
            <option>N1</option>
            <option>N3</option>
          </select>
        </label>
        <label>
          年份
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            <option value={0}>全部年份</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <label>
          场次
          <select value={id} onChange={(e) => setId(e.target.value)}>
            {choices.map((x) => (
              <option key={x.id} value={x.id}>
                {x.year} 年 {String(x.month).padStart(2, "0")} 月
              </option>
            ))}
          </select>
        </label>
      </div>
      <DataAuditCard exam={id} />
      <ReadingReview units={group} onRead={onRead} />
      {selected ? (
        <section className="jlpt-exam-reader">
          <div className="jlpt-exam-meta">
            <h2>{selected.title}</h2>
            <span>
              {selected.level} · {selected.year} 年 {selected.month} 月 ·{" "}
              {level === "N3" && passages.length ? articleStatusLabel(passages[0]) : (selected.pages || "—") + " 页"}
            </span>
          </div>
          {passages.length ? (
            <div className="jlpt-units">
              {passages.map((a) => {
                const qs = a.readingQuestions!;
                return (
                  <button key={a.id} onClick={() => onRead(a)}>
                    <small>
                      {a.readingKind} · 第 {qs[0].number}
                      {qs.length > 1 ? "–" + qs[qs.length - 1].number : ""} 题
                    </small>
                    <strong>{a.title.split(" · ").at(-1)}</strong>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <p className="jlpt-exam-note">OCR 原文，尚未逐篇校对。</p>
              <pre>{text}</pre>
            </>
          )}
        </section>
      ) : (
        <p>暂无可用试卷。</p>
      )}
    </main>
  );
}
