import type { QuestionPointsPayload } from "../lib/points";
import type { PointTerm } from "../lib/points";
import { sectionLabel } from "../lib/points";


interface Props {
  number: number;
  payload: QuestionPointsPayload | null;
  error: string | null;
  /** 题目本身：正文里划到含空位的句子时，即使没有考点也要能看到对应题目 */
  question?: { stem: string; options: string[] } | null;
  /** 考点在题库里可刷的题数 */
  quizCountOf: (pointId: string) => number;
  onClose: () => void;
  onOpenPoint: (id: string) => void;
  onDrill: (point: PointTerm) => void;
  /** 跳到同考点的另一道题 */
  onJump: (articleId: string, start: number, end: number) => void;
}


/** 最多列出几处「同考点还考过」 */
const RELATED_PREVIEW = 6;

const KIND_LABEL = { usage: "用法辨析", blank: "填空", body: "正文" } as const;


/** 本题命中处的用法徽标（与考点地图同一套类名） */
function HereUsage({ entry }: { entry: QuestionPointsPayload["points"][number] }) {
  const usage = entry.here[0]?.usage;
  const kind = entry.here[0]?.kind ?? "blank";
  if (!usage || usage.missing) {
    return <span className="usage-badge missing">{kind === "usage" ? "用法辨析题 · 未判读" : "未判读"}</span>;
  }
  if (usage.usage === "other") {
    return (
      <span className="usage-badge other" title="命中的是题干或选项里的形式，不属于本考点的用法">
        {kind === "usage" ? "用法辨析题" : KIND_LABEL[kind]} · 非本考点用法
      </span>
    );
  }
  return (
    <span className="usage-badge">
      {kind === "usage" ? "用法辨析题 · " : ""}
      {usage.usage ? `用法 ${usage.usage} · ` : ""}
      {usage.label}
      {usage.meaning ? <em>{usage.meaning}</em> : null}
      <span className={`conf conf-${usage.confidence >= 0.75 ? "high" : usage.confidence >= 0.5 ? "mid" : "low"}`} title={`置信度 ${usage.confidence.toFixed(2)}`}>
        {usage.confidence.toFixed(2)}
      </span>
    </span>
  );
}


/**
 * 考点提示卡：划到某道完型/阅读题时弹出 —— 这道题考了哪个考点、是第几种用法、
 * 同考点还在哪些年份考过，可一键跳到考点地图或直接刷这个考点的选择题。
 */
export default function QuestionPointCard({
  number,
  payload,
  error,
  question,
  quizCountOf,
  onClose,
  onOpenPoint,
  onDrill,
  onJump,
}: Props) {
  const points = payload?.points ?? [];

  return (
    <aside className="qp-card" role="dialog" aria-label={`第 ${number} 题考点提示`} data-testid="question-points">
      <header className="qp-head">
        <span className="kicker">第 {number} 题 · 考点提示</span>
        <button type="button" className="qp-close" onClick={onClose} aria-label="关闭考点提示">
          ×
        </button>
      </header>

      {question && (
        <div className="qp-question">
          <p className="qp-stem">{question.stem}</p>
          <ol className="qp-options">
            {question.options.map((option, index) => (
              <li key={index}>
                <span>{String.fromCharCode(65 + index)}．</span>
                {option}
              </li>
            ))}
          </ol>
        </div>
      )}

      {!payload && !error && <p className="qp-line">正在查这道题的考点……</p>}
      {error && <p className="qp-line error">考点查询失败：{error}</p>}
      {payload && points.length === 0 && (
        <p className="qp-line">这道题没有对应到手册里的考点（词汇、读音或理解题不在考点地图的检索范围内）。</p>
      )}

      {points.map((entry) => {
        const drillable = quizCountOf(entry.point.id);
        const years = Object.entries(entry.relatedByYear)
          .map(([year, count]) => ({ year: Number(year), count }))
          .sort((a, b) => b.year - a.year);
        return (
          <section className="qp-entry" key={entry.point.id}>
            <div className="qp-entry-head">
              <button type="button" className="qp-name jp" onClick={() => onOpenPoint(entry.point.id)} title="在考点地图里查看">
                {entry.point.name}
              </button>
              <span className="qp-meta">
                {entry.point.sectionNo}
                {entry.point.group ? ` · ${entry.point.group}` : ""}
              </span>
            </div>
            <HereUsage entry={entry} />

            {entry.relatedCount > 0 ? (
              <div className="qp-related">
                <p className="qp-related-title">
                  同考点还考过 <b>{entry.relatedCount}</b> 题
                  <span className="qp-years">
                    {years.slice(0, 5).map((y) => (
                      <i key={y.year}>
                        {y.year}
                        {y.count > 1 ? `×${y.count}` : ""}
                      </i>
                    ))}
                  </span>
                </p>
                <ul className="qp-related-list">
                  {entry.related.slice(0, RELATED_PREVIEW).map((item) => (
                    <li key={`${item.articleId}-${item.number}-${item.kind}`}>
                      <button
                        type="button"
                        onClick={() => onJump(item.articleId, item.start, item.end)}
                        title="跳到那道题"
                      >
                        <b>{item.year}</b>
                        {sectionLabel(item.section)}
                        <span>
                          第 {item.number} 题 · {KIND_LABEL[item.kind] ?? item.kind}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {entry.relatedCount > RELATED_PREVIEW && (
                  <button type="button" className="qp-more" onClick={() => onOpenPoint(entry.point.id)}>
                    看全部 {entry.relatedCount} 处 ↓
                  </button>
                )}
              </div>
            ) : (
              <p className="qp-line">近年的真题里这个考点只在本题出现过。</p>
            )}

            <div className="qp-actions">
              <button type="button" className="btn" onClick={() => onOpenPoint(entry.point.id)} data-testid="qp-open-point">
                考点分布 ↗
              </button>
              {drillable > 0 ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => onDrill({ id: entry.point.id, name: entry.point.name })}
                  data-testid="qp-drill"
                >
                  练本考点（{drillable} 题）
                </button>
              ) : (
                <button type="button" className="btn" disabled title="题库里暂时没有这个考点的选择题">
                  暂无可刷的题
                </button>
              )}
            </div>
          </section>
        );
      })}
    </aside>
  );
}
