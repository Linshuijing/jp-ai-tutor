import { useEffect, useState } from "react";
import "./data-audit.css";

type Audit = {
  ok: boolean;
  errors: number;
  warnings: number;
  exams: { total: number; byLevel: Record<string, number> };
  reading: { totalArticles: number; totalQuestions: number; byLevel: Record<string, { articles: number; questions: number }> };
  archived: number;
  flaggedPapers: number;
  sourceWarnings: number;
  flags: Record<string,{issues:number; conflicts:number; referenceQuestions:number[]; sources:string[]}>;
};

function Count({ label, value }: { label: string; value: number }) {
  return <span className="jlpt-audit-count"><b>{value.toLocaleString("zh-CN")}</b>{label}</span>;
}

/** 展示数据状态，不把结构校验通过误说成内容已经人工校对。 */
export function DataAuditCard({exam}: {exam: string}) {
  const [audit, setAudit] = useState<Audit | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/jlpt-audit", { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((payload: Audit) => setAudit(payload))
      .catch(() => { /* 数据页不可用时不打断真题入口 */ });
    return () => controller.abort();
  }, []);
  if (!audit) return null;
  const flag = audit.flags[exam];
  return <section className="jlpt-audit-card" aria-label="JLPT 数据状态">
    <div className="jlpt-audit-head">
      <div>
        <small>数据状态</small>
        <strong>{audit.ok ? "结构校验通过" : "发现结构错误"}</strong>
      </div>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? "收起详情" : "查看复核范围"}
      </button>
    </div>
    <div className="jlpt-audit-counts">
      <Count label="份试卷" value={audit.exams.total} />
      <Count label="篇文章" value={audit.reading.totalArticles} />
      <Count label="道阅读题" value={audit.reading.totalQuestions} />
      <Count label="场有复核提示" value={audit.flaggedPapers} />
    </div>
    {flag && <p role="note">本场有复核标记，遇到分歧请对照原卷。{flag.referenceQuestions.map(n => "第 " + n + " 题的保留答案与答案表不一致。")}{flag.sources.length > 0 && "有分篇与来源材料存在文字差异。"}</p>}
    {open && <div className="jlpt-audit-detail">
      <p>N1 {audit.reading.byLevel.N1?.articles ?? 0} 篇 / {audit.reading.byLevel.N1?.questions ?? 0} 题，N2 {audit.reading.byLevel.N2?.articles ?? 0} 篇 / {audit.reading.byLevel.N2?.questions ?? 0} 题。</p>
      <p>{audit.sourceWarnings} 篇与来源材料有差异。{audit.archived} 条旧 OCR 整卷已有分篇，未重复计入。原卷注释和下划线仅描述排版。</p>
      <small>数据校验只说明字段和坐标结构可读，不能替代人工核对原卷。</small>
    </div>}
  </section>;
}
