import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type {
  FreeUsageQuestion,
  HitAnalysis,
  PointDetailPayload,
  PointHit,
  PointListItem,
  PointMapPayload,
} from "../lib/points";
import { fetchPointDetail, fetchPointMap, sectionLabel } from "../lib/points";


interface Props {
  /** 点「回到原文」时交回文章 id 与命中区间，由外层切文章并恢复高亮 */
  onJump: (articleId: string, start: number, end: number) => void;
  /** 外部要求定位到某个考点（如刷题视图的「看考点分布」）：nonce 变化时生效 */
  request?: { id: string; nonce: number } | null;
  /** 「练本考点」：去刷题视图做这个考点的选择题 */
  onDrill?: (pointId: string, name: string) => void;
}


/** 真题印证每年默认展示的条数，其余折叠 */
const YEAR_PREVIEW = 6;

/** 题型分桶：辨析题最高优先级，完型/翻译其次，阅读原文默认折叠 */
const BUCKETS = [
  { key: "usage", label: "用法辨析" },
  { key: "blankCloze", label: "完型填空" },
  { key: "blankReading", label: "阅读填空" },
  { key: "clozeBody", label: "完型正文" },
  { key: "translation", label: "翻译" },
  { key: "readingBody", label: "阅读原文" },
];

const DEFAULT_BUCKETS = ["usage", "blankCloze", "blankReading", "clozeBody", "translation"];


function bucketOf(hit: PointHit): string {
  if (hit.kind === "usage") return "usage";
  if (hit.kind === "blank") return hit.section === "reading" ? "blankReading" : "blankCloze";
  if (hit.section === "translation") return "translation";
  if (hit.section === "reading") return "readingBody";
  return "clozeBody";
}


function primaryAnalysis(hit: PointHit): HitAnalysis | undefined {
  const slot = hit.kind === "usage" ? "passage" : "self";
  return hit.analyses?.find((a) => a.slot === slot) ?? hit.analyses?.[0];
}


/** 把句子里的命中片段包成 <mark>，只切分文本、不增删字符 */
function HitSentence({ hit }: { hit: PointHit }) {
  const nodes: ReactNode[] = [];
  let at = 0;
  hit.matches.forEach((m, i) => {
    const start = Math.max(at, Math.min(m.start, hit.sentence.length));
    const end = Math.max(start, Math.min(m.end, hit.sentence.length));
    if (start > at) nodes.push(<Fragment key={`t${i}`}>{hit.sentence.slice(at, start)}</Fragment>);
    if (end > start) nodes.push(<mark key={`m${i}`}>{hit.sentence.slice(start, end)}</mark>);
    at = end;
  });
  if (at < hit.sentence.length) nodes.push(<Fragment key="tail">{hit.sentence.slice(at)}</Fragment>);
  return <>{nodes}</>;
}


function Confidence({ value }: { value: number }) {
  if (!Number.isFinite(value) || value <= 0) return null;
  const tone = value >= 0.75 ? "high" : value >= 0.5 ? "mid" : "low";
  return (
    <span className={`conf conf-${tone}`} title={`置信度 ${value.toFixed(2)}`}>
      {value.toFixed(2)}
    </span>
  );
}


/** 用法徽标：用法编号 + 用法名 + 中文意思 + 置信度 */
function UsageBadge({ analysis }: { analysis?: HitAnalysis }) {
  if (!analysis || analysis.missing) {
    return <span className="usage-badge missing">未判读</span>;
  }
  if (analysis.usage === "other") {
    return <span className="usage-badge other">非本考点用法</span>;
  }
  const prefix = analysis.usage ? `用法 ${analysis.usage} · ` : "";
  return (
    <span className="usage-badge">
      {prefix}
      {analysis.label}
      {analysis.meaning ? <em>{analysis.meaning}</em> : null}
      <Confidence value={analysis.confidence} />
    </span>
  );
}


/** 年份分布：命中集中在最近哪几年 */
function YearBars({ byYear }: { byYear: Record<string, number> }) {
  const years = Object.keys(byYear)
    .map(Number)
    .filter((y) => Number.isFinite(y))
    .sort((a, b) => a - b);
  if (years.length === 0) return null;
  const max = Math.max(...years.map((y) => byYear[String(y)] ?? 0), 1);
  const first = years[0];
  const last = years[years.length - 1];
  const range: number[] = [];
  for (let y = first; y <= last; y += 1) range.push(y);

  return (
    <div className="year-chart" role="img" aria-label={`${first}—${last} 年真题命中分布`}>
      <div className="year-bars">
        {range.map((y) => {
          const value = byYear[String(y)] ?? 0;
          return (
            <div className={`year-bar ${value === 0 ? "is-empty" : ""}`} key={y} title={`${y} 年：${value} 处`}>
              <div className="year-bar-track">
                <div
                  className="year-bar-fill"
                  style={{ height: `${value === 0 ? 0 : Math.max(10, Math.round((value / max) * 100))}%` }}
                />
              </div>
              <span className="year-bar-label">{String(y).slice(2)}</span>
            </div>
          );
        })}
      </div>
      <p className="year-chart-note">横轴为年份（09—26），纵轴为该年命中数（含全部题型）</p>
    </div>
  );
}


/** 用法分布表：直接回答「主要考第几个意思」 */
function UsageTable({
  stats,
  active,
  onPick,
}: {
  stats: { key: string; label: string; count: number; special?: boolean }[];
  active: string | null;
  onPick: (key: string | null) => void;
}) {
  const max = Math.max(...stats.filter((s) => !s.special).map((s) => s.count), 1);
  const total = stats.reduce((n, s) => n + s.count, 0) || 1;
  return (
    <section className="usage-table">
      <h3 className="map-sec-head">
        用法分布<em>按主判读统计，点一行可筛选</em>
      </h3>
      <ul>
        {stats.map((stat) => (
          <li key={stat.key} className={stat.special ? "special" : ""}>
            <button
              type="button"
              className={active === stat.key ? "active" : ""}
              onClick={() => onPick(active === stat.key ? null : stat.key)}
              disabled={stat.count === 0}
            >
              <span className="ut-label">{stat.special ? stat.label : `用法 ${stat.key} · ${stat.label}`}</span>
              <span className="ut-track">
                <span
                  className={`ut-fill ${stat.special ? "special" : ""}`}
                  style={{ width: `${stat.count === 0 ? 0 : Math.max(3, Math.round((stat.count / max) * 100))}%` }}
                />
              </span>
              <span className="ut-count">
                {stat.count}
                <em>{Math.round((stat.count / total) * 100)}%</em>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}


function JumpButton({ articleId, start, end, onJump }: { articleId: string; start: number; end: number; onJump: Props["onJump"] }) {
  return (
    <button type="button" className="hit-jump" onClick={() => onJump(articleId, start, end)} title="回到原文定位">
      回原文 ↗
    </button>
  );
}


/** 用法辨析题卡：原文用法 + 四个选项的用法与中文意思全部常显 */
function UsageCard({ hit, onJump }: { hit: PointHit; onJump: Props["onJump"] }) {
  const quiz = hit.quiz;
  if (!quiz) return null;
  const bySlot = new Map((hit.analyses ?? []).map((a) => [a.slot, a]));

  return (
    <article className="quiz-card">
      <header className="quiz-head">
        <span className="quiz-meta">
          {hit.year} {sectionLabel(hit.section)} · 第 {quiz.number} 题 · {quiz.quoted}
        </span>
        <span className={`quiz-rel ${quiz.sameOrDifferent === "different" ? "diff" : "same"}`}>
          {quiz.sameOrDifferent === "different" ? "异用法" : "同用法"}
        </span>
        <JumpButton articleId={hit.articleId} start={hit.start} end={hit.end} onJump={onJump} />
      </header>

      <div className="quiz-passage">
        <span className="quiz-passage-tag">原文用法</span>
        <UsageBadge analysis={bySlot.get("passage")} />
        <p className="quiz-passage-text">{quiz.passage?.text}</p>
      </div>

      <ul className="quiz-options">
        {quiz.options.map((option) => {
          const analysis = bySlot.get(option.label as HitAnalysis["slot"]);
          return (
            <li key={option.label}>
              <span className="opt-key">{option.label}</span>
              <span className="opt-text">{option.text}</span>
              <span className="opt-usage">
                <UsageBadge analysis={analysis} />
              </span>
              {analysis?.reason && !analysis.missing ? <span className="opt-reason">{analysis.reason}</span> : null}
            </li>
          );
        })}
      </ul>
    </article>
  );
}


/** 空位题卡：空位前后原文 + 四选项 + 判读 */
function BlankCard({ hit, onJump }: { hit: PointHit; onJump: Props["onJump"] }) {
  const quiz = hit.quiz;
  if (!quiz) return null;
  const analysis = primaryAnalysis(hit);
  const blank = quiz.blank;
  return (
    <article className="quiz-card">
      <header className="quiz-head">
        <span className="quiz-meta">
          {hit.year} {sectionLabel(hit.section)} · 第 {quiz.number} 题
        </span>
        <UsageBadge analysis={analysis} />
        <JumpButton articleId={hit.articleId} start={hit.start} end={hit.end} onJump={onJump} />
      </header>

      {blank?.found ? (
        <p className="quiz-blank">
          …{blank.before}
          <mark>（{quiz.marker ?? quiz.number}）</mark>
          {blank.after}…
        </p>
      ) : null}

      <div className="quiz-option-line">
        {quiz.options.map((option) => (
          <span key={option.label}>
            <b>{option.label}</b> {option.text}
          </span>
        ))}
      </div>

      {analysis?.reason && !analysis.missing ? <p className="quiz-reason">判读：{analysis.reason}</p> : null}
    </article>
  );
}


/** 正文命中卡：句子 + 用法徽标 + 判据 */
function BodyCard({ hit, onJump }: { hit: PointHit; onJump: Props["onJump"] }) {
  const analysis = primaryAnalysis(hit);
  return (
    <article className="quiz-card body-card">
      <header className="quiz-head">
        <span className="quiz-meta">
          {hit.year} {sectionLabel(hit.section)} · 第 {hit.passageIndex} 篇
        </span>
        <UsageBadge analysis={analysis} />
        <JumpButton articleId={hit.articleId} start={hit.start} end={hit.end} onJump={onJump} />
      </header>
      <p className="quiz-body-text">
        <HitSentence hit={hit} />
      </p>
      {analysis?.reason && !analysis.missing ? <p className="quiz-reason">判据：{analysis.reason}</p> : null}
    </article>
  );
}


function HitCard({ hit, onJump }: { hit: PointHit; onJump: Props["onJump"] }) {
  if (hit.kind === "usage") return <UsageCard hit={hit} onJump={onJump} />;
  if (hit.kind === "blank") return <BlankCard hit={hit} onJump={onJump} />;
  return <BodyCard hit={hit} onJump={onJump} />;
}


function FreeQuestionCard({ question, onJump }: { question: FreeUsageQuestion; onJump: Props["onJump"] }) {
  const bySlot = new Map(question.analyses.map((a) => [a.slot, a]));
  return (
    <article className="quiz-card free-card">
      <header className="quiz-head">
        <span className="quiz-meta">
          {question.year} {sectionLabel(question.section)} · 第 {question.number} 题 · {question.target}
        </span>
        <span className="quiz-rel free">手册外</span>
        <JumpButton articleId={question.articleId} start={question.start} end={question.end} onJump={onJump} />
      </header>
      <div className="quiz-passage">
        <span className="quiz-passage-tag">原文用法</span>
        <UsageBadge analysis={bySlot.get("passage")} />
        <p className="quiz-passage-text">{question.passage.text}</p>
      </div>
      <ul className="quiz-options">
        {question.options.map((option) => {
          const analysis = bySlot.get(option.label as HitAnalysis["slot"]);
          return (
            <li key={option.label}>
              <span className="opt-key">{option.label}</span>
              <span className="opt-text">{option.text}</span>
              <span className="opt-usage">
                <UsageBadge analysis={analysis} />
              </span>
              {analysis?.reason && !analysis.missing ? <span className="opt-reason">{analysis.reason}</span> : null}
            </li>
          );
        })}
      </ul>
    </article>
  );
}


function PointButton({
  point,
  active,
  onSelect,
}: {
  point: PointListItem & { compareCount?: number; ref?: boolean };
  active: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className={`map-point ${active ? "active" : ""}`}
      onClick={() => onSelect(point.id)}
      aria-current={active ? "true" : undefined}
    >
      <span className="map-point-name">
        {point.name}
        {point.ref ? <i className="map-point-ref">另见</i> : null}
      </span>
      <span className="map-point-meta">
        {point.usageCount} 用法
        {point.count > 0 ? <em>真题 {point.count}</em> : null}
        {point.compareCount ? <em className="compare">辨析 {point.compareCount}</em> : null}
      </span>
    </button>
  );
}


export default function PointMap({ onJump, request, onDrill }: Props) {
  const [data, setData] = useState<PointMapPayload | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get("point");
    } catch {
      return null;
    }
  });
  const [detail, setDetail] = useState<PointDetailPayload | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [buckets, setBuckets] = useState<Set<string>>(() => new Set(DEFAULT_BUCKETS));
  const [usageFilter, setUsageFilter] = useState<string | null>(null);
  const [expandedYears, setExpandedYears] = useState<Set<number>>(() => new Set());
  const [freeOpen, setFreeOpen] = useState(false);

  const cacheRef = useRef(new Map<string, PointDetailPayload>());
  const detailAbortRef = useRef<AbortController | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchPointMap(controller.signal)
      .then((payload) => {
        setData(payload);
        setListError(null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setListError(error instanceof Error ? error.message : String(error));
      });
    return () => controller.abort();
  }, []);

  const selectPoint = useCallback((id: string) => {
    setSelected(id);
    setUsageFilter(null);
    const root = rootRef.current;
    if (root && root.getBoundingClientRect().top < 0) {
      window.scrollTo({ top: window.scrollY + root.getBoundingClientRect().top - 72, behavior: "smooth" });
    }
  }, []);

  const showOverview = useCallback(() => {
    setSelected(null);
  }, []);

  // 外部请求定位：每次 nonce 变化都重新选中（同一个考点连点两次也要能滚回去）
  useEffect(() => {
    if (!request) return;
    setSelected(request.id);
    setUsageFilter(null);
  }, [request?.nonce]);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (selected) url.searchParams.set("point", selected);
      else url.searchParams.delete("point");
      window.history.replaceState(null, "", url);
    } catch {
      // 地址栏不可写时忽略
    }
  }, [selected]);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    const cached = cacheRef.current.get(selected);
    if (cached) {
      setDetail(cached);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    fetchPointDetail(selected, controller.signal)
      .then((payload) => {
        cacheRef.current.set(payload.point.id, payload);
        setDetail(payload);
        setDetailLoading(false);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setDetailError(error instanceof Error ? error.message : String(error));
        setDetailLoading(false);
      });
    return () => controller.abort();
  }, [selected]);

  const filteredSections = useMemo(() => {
    if (!data) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return data.sections;
    return data.sections
      .map((section) => ({
        ...section,
        points: section.points.filter((point) =>
          [point.name, point.group, point.summary, section.title].join(" ").toLowerCase().includes(needle),
        ),
      }))
      .filter((section) => section.points.length > 0);
  }, [data, query]);

  const visibleHits = useMemo(() => {
    if (!detail) return [];
    return detail.hits.filter((hit) => {
      if (!buckets.has(bucketOf(hit))) return false;
      if (!usageFilter) return true;
      return primaryAnalysis(hit)?.usage === usageFilter;
    });
  }, [detail, buckets, usageFilter]);

  const hitGroups = useMemo(() => {
    const map = new Map<number, PointHit[]>();
    for (const hit of visibleHits) {
      const list = map.get(hit.year) ?? [];
      list.push(hit);
      map.set(hit.year, list);
    }
    return [...map.entries()].sort((a, b) => b[0] - a[0]);
  }, [visibleHits]);

  useEffect(() => {
    setExpandedYears(new Set());
  }, [detail?.point.id]);

  const toggleYear = useCallback((year: number) => {
    setExpandedYears((previous) => {
      const next = new Set(previous);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });
  }, []);

  const toggleBucket = useCallback((key: string) => {
    setBuckets((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const totalMatched = filteredSections.reduce((n, s) => n + s.points.length, 0);
  const maxRank = data ? Math.max(...data.ranked.map((r) => r.articleCount), 1) : 1;
  const freeQuestions = data?.freeUsageQuestions ?? [];
  /** 当前考点在题库里可刷的题数（清单里同一考点的交叉引用项数值相同，取第一个即可） */
  const quizCount = selected
    ? (data?.sections ?? []).flatMap((s) => s.points).find((p) => p.id === selected)?.quizCount ?? 0
    : 0;

  return (
    <section className="map" ref={rootRef} data-testid="point-map">
      <aside className="map-side">
        <div className="map-side-head">
          <span className="kicker">考点地图</span>
          <p>按《考点背诵手册》九节划分</p>
        </div>
        <input
          className="map-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜考点、用法或小节…"
          aria-label="搜索考点"
        />
        <div className="map-list">
          <button
            type="button"
            className={`map-point map-point-overview ${selected === null ? "active" : ""}`}
            onClick={showOverview}
          >
            <span className="map-point-name">考频总览</span>
            <span className="map-point-meta">全部考点 · 按真题覆盖排序</span>
          </button>
          {filteredSections.map((section) => (
            <div className="map-group" key={section.id}>
              <div className="map-group-head">
                <b>{section.no}</b>
                <span>{section.title}</span>
                <em>{section.points.length}</em>
              </div>
              {section.points.map((point) => (
                <PointButton
                  key={`${section.id}-${point.id}`}
                  point={point}
                  active={selected === point.id}
                  onSelect={selectPoint}
                />
              ))}
            </div>
          ))}
          {data && totalMatched === 0 && <p className="map-empty">没有匹配的考点，换个关键词试试。</p>}
          {!data && !listError && <p className="map-empty">正在加载考点清单……</p>}
          {listError && <p className="map-empty error">考点清单加载失败：{listError}</p>}
        </div>
      </aside>

      <div className="map-mobile-bar">
        <select
          className="picker"
          value={selected ?? ""}
          onChange={(e) => (e.target.value ? selectPoint(e.target.value) : showOverview())}
          aria-label="选择考点"
        >
          <option value="">考频总览</option>
          {(data?.sections ?? []).map((section) => (
            <optgroup key={section.id} label={`${section.no} ${section.title}`}>
              {section.points.map((point) => (
                <option key={`${section.id}-${point.id}`} value={point.id}>
                  {point.name}（{point.usageCount} 用法）
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <main className="map-main">
        {!selected && (
          <>
            <header className="map-hero">
              <span className="kicker">考频总览</span>
              <h2>
                九节 · {data?.totals.points ?? "—"} 个考点 · {data?.totals.usages ?? "—"} 条用法
              </h2>
              <p>
                {data
                  ? `在 ${data.totals.articles} 篇真题中检索到 ${data.totals.hits.toLocaleString("zh-CN")} 处考查点，覆盖 ${data.totals.pointsWithHits} 个考点。`
                  : "正在统计真题命中……"}
              </p>
            </header>

            {data && (
              <>
                <div className="map-stats">
                  <div className="map-stat">
                    <b>{data.totals.points}</b>
                    <span>考点</span>
                  </div>
                  <div className="map-stat">
                    <b>{data.totals.usages}</b>
                    <span>用法分组</span>
                  </div>
                  <div className="map-stat">
                    <b>{data.totals.hits.toLocaleString("zh-CN")}</b>
                    <span>真题考查点</span>
                  </div>
                  <div className="map-stat">
                    <b>{freeQuestions.length}</b>
                    <span>手册外辨析题</span>
                  </div>
                </div>

                <section className="map-rank">
                  <h3 className="map-sec-head">
                    真题覆盖榜<em>按覆盖篇数排序</em>
                  </h3>
                  <ol>
                    {data.ranked.map((ranked, index) => {
                      const point = data.sections.flatMap((s) => s.points).find((p) => p.id === ranked.id);
                      return (
                        <li key={ranked.id}>
                          <button type="button" onClick={() => selectPoint(ranked.id)}>
                            <span className="rank-no">{index + 1}</span>
                            <span className="rank-name">{ranked.name}</span>
                            <span className="rank-track">
                              <span
                                className="rank-fill"
                                style={{ width: `${Math.max(4, Math.round((ranked.articleCount / maxRank) * 100))}%` }}
                              />
                            </span>
                            <span className="rank-value">
                              {ranked.articleCount} 篇<em>{ranked.count} 处</em>
                            </span>
                            <span className="rank-group">{point?.group ?? ""}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </section>

                {freeQuestions.length > 0 && (
                  <section className="free-block">
                    <h3 className="map-sec-head">
                      手册外辨析题<em>目标形式手册未单列，按上下文直判</em>
                    </h3>
                    <button type="button" className="free-toggle" onClick={() => setFreeOpen((v) => !v)}>
                      {freeOpen ? "收起" : `展开 ${freeQuestions.length} 道`}
                    </button>
                    {freeOpen && (
                      <div className="free-list">
                        {freeQuestions.map((question) => (
                          <FreeQuestionCard
                            key={`${question.articleId}-${question.number}`}
                            question={question}
                            onJump={onJump}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                )}

                <p className="map-note">
                  考点分区沿用《{data.source.title}》（{data.source.author}）的九节结构；检索面为正文 + 空位题 + 用法辨析题，
                  词汇/理解题不进入统计。判读由外部 harness 生成，标注「AI 判读」与非官方解析。
                </p>
              </>
            )}
          </>
        )}

        {selected && detailLoading && (
          <div className="map-hero">
            <span className="kicker">加载中</span>
            <h2>正在检索该考点……</h2>
          </div>
        )}

        {selected && detailError && (
          <div className="map-hero">
            <span className="kicker">出错了</span>
            <h2>考点详情加载失败</h2>
            <p>{detailError}</p>
          </div>
        )}

        {selected && detail && (
          <>
            <header className="map-hero">
              <span className="kicker">
                {detail.point.sectionNo} · {detail.point.sectionTitle}
                {detail.point.group ? ` · ${detail.point.group}` : ""}
              </span>
              <h2>{detail.point.name}</h2>
              <p>{detail.point.summary}</p>
              <div className="map-hero-meta">
                <span>{detail.point.usages.length} 类用法</span>
                <span>辨析 {detail.byBucket.usage ?? 0}</span>
                <span>填空 {(detail.byBucket.blankCloze ?? 0) + (detail.byBucket.blankReading ?? 0)}</span>
                <span>完型正文 {detail.byBucket.clozeBody ?? 0}</span>
                <span>翻译 {detail.byBucket.translation ?? 0}</span>
                <span>阅读原文 {detail.byBucket.readingBody ?? 0}</span>
                {detail.analysis.available ? (
                  <span>判读覆盖 {Math.round(detail.analysis.coverage * 100)}%</span>
                ) : (
                  <span>判读未生成</span>
                )}
              </div>
              {detail.point.searchNote && <p className="map-hero-note">{detail.point.searchNote}</p>}
              {onDrill && quizCount > 0 && (
                <button
                  type="button"
                  className="btn primary map-drill"
                  onClick={() => onDrill(detail.point.id, detail.point.name)}
                  data-testid="map-drill"
                >
                  练本考点 · {quizCount} 道选择题
                </button>
              )}
            </header>

            <YearBars byYear={detail.byYear} />

            <div className="scope-chips" role="group" aria-label="按题型筛选">
              {BUCKETS.map((bucket) => {
                const count = detail.byBucket[bucket.key] ?? 0;
                return (
                  <button
                    key={bucket.key}
                    type="button"
                    className={`chip ${buckets.has(bucket.key) ? "active" : ""}`}
                    onClick={() => toggleBucket(bucket.key)}
                    aria-pressed={buckets.has(bucket.key)}
                    disabled={count === 0}
                  >
                    {bucket.label} {count}
                  </button>
                );
              })}
            </div>

            {detail.usageStats.length > 0 && (
              <UsageTable stats={detail.usageStats} active={usageFilter} onPick={setUsageFilter} />
            )}

            <section className="hit-block">
              <h3 className="map-sec-head">
                真题印证<em>
                  {visibleHits.length} / {detail.count} 处
                </em>
              </h3>
              <p className="hit-note">
                辨析题的原文用法与四个选项用法都直接列出，只给语法事实，不标答案；空位题给空位上下文与判读。
              </p>
              {hitGroups.length === 0 && <p className="map-empty">当前筛选下没有命中，换个题型试试。</p>}
              {hitGroups.map(([year, hits]) => {
                const expanded = expandedYears.has(year);
                const shown = expanded ? hits : hits.slice(0, YEAR_PREVIEW);
                return (
                  <div className="hit-year" key={year}>
                    <div className="hit-year-head">
                      <b>{year}</b>
                      <span>{hits.length} 处</span>
                    </div>
                    <div className="hit-cards">
                      {shown.map((hit) => (
                        <HitCard
                          key={`${hit.articleId}-${hit.kind}-${hit.start}`}
                          hit={hit}
                          onJump={onJump}
                        />
                      ))}
                    </div>
                    {hits.length > shown.length && (
                      <button type="button" className="hit-more" onClick={() => toggleYear(year)}>
                        展开该年剩余 {hits.length - shown.length} 处 ↓
                      </button>
                    )}
                  </div>
                );
              })}
              {detail.truncated && (
                <p className="hit-note">命中过多，此处只列出前 {detail.hits.length} 处；统计按全量计算。</p>
              )}
            </section>

            <section className="usage-block">
              <h3 className="map-sec-head">
                手册用法<em>共 {detail.point.usages.length} 类</em>
              </h3>
              {detail.point.usages.map((usage) => (
                <article className="usage" key={usage.key}>
                  <div className="usage-head">
                    <span className="usage-key">{usage.key}</span>
                    <h4>{usage.label}</h4>
                  </div>
                  {usage.note && <p className="usage-note">{usage.note}</p>}
                  {usage.examples.map((example, i) => (
                    <div className="usage-ex" key={i}>
                      <p className="ex-ja">{example.ja}</p>
                      <p className="ex-zh">{example.zh}</p>
                    </div>
                  ))}
                </article>
              ))}
            </section>
          </>
        )}
      </main>
    </section>
  );
}
