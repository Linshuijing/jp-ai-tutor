import type { Analysis, Selection } from "../types";
import type { PointTerm } from "../lib/points";
import CollectButton from "./CollectButton";
import { useCollectEnv } from "./collectContext";


interface Props {
  analysis: Analysis;
  /** full：正文下方的讲解面板；compact：学习记录卡片里的摘要（可展开） */
  variant?: "full" | "compact";
  /** 选区原文：单字/单词的「翻译」常与原文相同，此时省略该段，避免重复 */
  selectionText?: string;
  /** 当前选区：full 版里每个词、每个语法点都可收藏，需要它记来源 */
  selection?: Selection;
}


/** 词汇卡片收藏进笔记本时的正文：读音 词性 / 释义 / 活用 / 原形，一行一项 */
function tokenBody(t: Analysis["tokens"][number]): string {
  return [
    [t.reading, t.pos].filter(Boolean).join(" "),
    t.meaningZh,
    t.conjugationZh ? `活用：${t.conjugationZh}` : "",
    t.lemma && t.lemma !== t.text ? `原形：${t.lemma}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}


/** 语法点旁边的「考点」链接：表达式命中手册里的某个考点时可跳到考点地图或刷题 */
function PointLinks({ points }: { points: PointTerm[] }) {
  const env = useCollectEnv();
  if (points.length === 0) return null;
  return (
    <span className="grammar-points-links">
      {points.map((point) => (
        <span className="grammar-point-link" key={point.id}>
          <button type="button" onClick={() => env.onOpenPoint(point.id)} title="在考点地图里查看真题分布">
            考点：{point.name} ↗
          </button>
          <button type="button" className="drill-link" onClick={() => env.onDrill(point)} title="刷这个考点的选择题">
            刷题
          </button>
        </span>
      ))}
    </span>
  );
}


/**
 * 讲解结果渲染器：讲解面板与学习记录卡片共用同一份数据结构与排版语言，
 * 差别只在信息密度 —— full 全部展开，compact 只留翻译，其余折叠进 details。
 * full 版里：单词 → 词汇辨析，语法点 → 语法辨析，一键收藏进笔记本。
 */
export default function AnalysisView({ analysis, variant = "full", selectionText, selection }: Props) {
  const env = useCollectEnv();
  /** 旧讲解记录没有 collocations 字段，统一按空数组处理 */
  const collocations = analysis.collocations ?? [];
  const translationRepeatsSelection =
    Boolean(selectionText) && analysis.translationZh.trim() === (selectionText ?? "").trim();
  const canCollect = variant === "full" && Boolean(selection) && env.articleId !== null;
  const sourceOf = (s?: Selection) => (s ? env.sourceOf(s) : null);

  if (variant === "compact") {
    return (
      <div className="analysis-compact">
        {!translationRepeatsSelection && <p className="translation">{analysis.translationZh}</p>}

        {analysis.tokens.length > 0 && (
          <details className="mini-block">
            <summary>词汇与活用（{analysis.tokens.length}）</summary>
            <div className="mini-token-list">
              {analysis.tokens.map((t, i) => (
                <div className="mini-token" key={i}>
                  <span className="jp">{t.text}</span>
                  {t.reading && <span className="reading">{t.reading}</span>}
                  {t.pos && <span className="pos">{t.pos}</span>}
                  <span className="meaning">
                    {t.meaningZh ?? "—"}
                    {t.conjugationZh ? ` · ${t.conjugationZh}` : ""}
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}

        {analysis.structure.length > 0 && (
          <details className="mini-block">
            <summary>句子结构（{analysis.structure.length}）</summary>
            {analysis.structure.map((s, i) => (
              <div className="struct-item" key={i}>
                <span className="jp">{s.text}</span>
                <span className="role">{s.roleZh}</span>
                <p>{s.explanationZh}</p>
              </div>
            ))}
          </details>
        )}

        {analysis.grammarPoints.length > 0 && (
          <details className="mini-block">
            <summary>语法点（{analysis.grammarPoints.length}）</summary>
            {analysis.grammarPoints.map((g, i) => (
              <div className="grammar-item" key={i}>
                <span className="jp">{g.expression}</span>
                <p>{g.explanationZh}</p>
              </div>
            ))}
          </details>
        )}

        {collocations.length > 0 && (
          <details className="mini-block">
            <summary>固定搭配（{collocations.length}）</summary>
            {collocations.map((c, i) => (
              <div className="colloc-item" key={i}>
                <span className="jp">{c.phrase}</span>
                {c.reading && <span className="colloc-reading">{c.reading}</span>}
                <p>{c.meaningZh}{c.usageZh ? ` · ${c.usageZh}` : ""}</p>
              </div>
            ))}
          </details>
        )}

{analysis.notes.length > 0 && (
          <details className="mini-block">
            <summary>备注（{analysis.notes.length}）</summary>
            {analysis.notes.map((n, i) => (
              <div className="note-item" key={i}>
                {n}
              </div>
            ))}
          </details>
        )}
      </div>
    );
  }

  return (
    <>
      {!translationRepeatsSelection && (
        <section className="result-section">
          <h3>翻译</h3>
          <p className="translation">{analysis.translationZh}</p>
        </section>
      )}

      <section className="result-section">
        <h3>词汇与活用</h3>
        {analysis.tokens.length === 0 && <p className="translation">（无）</p>}
        <div className="token-list">
          {analysis.tokens.map((t, i) => (
            <div className="token-card" key={i}>
              <div className="token-head">
                <span className="jp">{t.text}</span>
                {t.pos && <span className="pos">{t.pos}</span>}
                {canCollect && (
                  <CollectButton
                    className="small"
                    defaultBook="vocab"
                    draft={{ title: t.text, body: tokenBody(t), source: sourceOf(selection) }}
                    onSaved={env.onSaved}
                  />
                )}
              </div>
              {t.reading && <div className="reading">{t.reading}</div>}
              {t.meaningZh && <div className="meaning">{t.meaningZh}</div>}
              {t.conjugationZh && <div className="conj">活用：{t.conjugationZh}</div>}
              {t.lemma && t.lemma !== t.text && <div className="conj">原形：{t.lemma}</div>}
            </div>
          ))}
        </div>
      </section>

      <section className="result-section">
        <h3>句子结构</h3>
        {analysis.structure.length === 0 && <p className="translation">（无）</p>}
        {analysis.structure.map((s, i) => (
          <div className="struct-item" key={i}>
            <span className="jp">{s.text}</span>
            <span className="role">{s.roleZh}</span>
            <p>{s.explanationZh}</p>
          </div>
        ))}
      </section>

      <section className="result-section">
        <h3>语法点</h3>
        {analysis.grammarPoints.length === 0 && <p className="translation">（无）</p>}
        {analysis.grammarPoints.map((g, i) => (
          <div className="grammar-item" key={i}>
            <div className="token-head">
              <span className="jp">{g.expression}</span>
              {canCollect && (
                <CollectButton
                  className="small"
                  defaultBook="grammar"
                  pointId={env.pointsInText(g.expression)[0]?.id ?? null}
                  draft={{
                    title: g.expression,
                    body: [g.explanationZh, selectionText ? `例句：${selectionText}` : ""].filter(Boolean).join("\n"),
                    source: sourceOf(selection),
                  }}
                  onSaved={env.onSaved}
                />
              )}
            </div>
            <p>{g.explanationZh}</p>
            <PointLinks points={env.pointsInText(g.expression)} />
          </div>
        ))}
      </section>

      <section className="result-section">
        <h3>固定搭配</h3>
        {collocations.length === 0 && <p className="translation">（无）</p>}
        {collocations.map((c, i) => (
          <div className="colloc-item" key={i}>
            <div className="token-head">
              <span className="jp">{c.phrase}</span>
              {c.reading && <span className="colloc-reading">{c.reading}</span>}
              {canCollect && (
                <CollectButton
                  className="small"
                  defaultBook="collocation"
                  draft={{
                    title: c.phrase,
                    body: [
                      c.reading ? `读音：${c.reading}` : "",
                      c.meaningZh,
                      c.usageZh,
                      selectionText ? `例句：${selectionText}` : "",
                    ]
                      .filter(Boolean)
                      .join("\n"),
                    source: sourceOf(selection),
                  }}
                  onSaved={env.onSaved}
                />
              )}
            </div>
            <p>{c.meaningZh}</p>
            {c.usageZh && <p className="colloc-usage">{c.usageZh}</p>}
          </div>
        ))}
      </section>

      {analysis.notes.length > 0 && (
        <section className="result-section">
          <h3>备注</h3>
          {analysis.notes.map((n, i) => (
            <div className="note-item" key={i}>
              {n}
            </div>
          ))}
        </section>
      )}
    </>
  );
}
