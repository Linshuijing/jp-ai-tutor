import { useMemo, useState } from "react";
import type { Note } from "../lib/notebook";
import type { NoteStatHit } from "../lib/noteStats";
import { sectionLabel } from "../lib/points";
import HighlightedText from "./HighlightedText";


interface Props {
  note: Note;
  /** 点击某处出现 → 打开原文并定位 */
  onJump: (articleId: string, start: number, end: number) => void;
  /** 语法笔记 → 去考点地图看完整考查分布 */
  onOpenPoint: (id: string) => void;
  /** 明细按需现算（单词：词形全量检索；结果不落库） */
  statHitsOf: (note: Note) => NoteStatHit[] | null;
  /** 当前语料指纹：与快照不一致时提示「可重算」 */
  currentStamp?: string;
}

/** 明细一次最多列这么多条：高亮句子 + 按钮，再多就没法扫读了 */
const HIT_PREVIEW = 60;
/** 年份徽标最多显示几个：超出的用「…」带过 */
const YEAR_PREVIEW = 6;


function yearChips(byYear: Record<string, number> | undefined): [string, number][] {
  return Object.entries(byYear ?? {})
    .map(([year, count]) => [year, Number(count)] as [string, number])
    .filter(([, count]) => count > 0)
    .sort((a, b) => Number(b[0]) - Number(a[0]));
}


/**
 * 笔记本卡片上的「历年出现」徽标与明细。
 *
 * 口径（与产品确认一致）：
 *   - 单词：辞书形 + 全部活用形在真题正文与题目里的字面出现处数；
 *   - 语法：考点考查处数（同句/同题只计一次）与字面出现次数并列；
 *   - 明细在展开时按需检索，不随笔记一起存储。
 */
export default function NoteStatsBadge({ note, onJump, onOpenPoint, statHitsOf, currentStamp }: Props) {
  const [open, setOpen] = useState(false);
  const stats = note.stats ?? null;

  const hits = useMemo(() => (open ? statHitsOf(note) : null), [open, note, statHitsOf]);

  if (!stats) return null;

  const occur = stats.occur ?? null;
  const exam = stats.point ?? null;
  const isGrammar = stats.kind === "grammar";
  const stale = Boolean(currentStamp && stats.dataStamp && stats.dataStamp !== currentStamp);
  const yearSource = occur?.byYear ?? exam?.byYear;
  const years = yearChips(yearSource);
  const hasOccurrence = Boolean(occur && occur.total > 0);
  const noForms = isGrammar && (stats.patterns?.length ?? 0) === 0 && !stats.forms?.length;

  const headline = isGrammar
    ? [exam ? `考查 ${exam.total} 处` : null, occur ? `出现 ${occur.total} 次` : null]
        .filter(Boolean)
        .join(" · ") || "历年 —"
    : occur
      ? `历年 ${occur.total} 处 · ${occur.articleCount} 篇`
      : "历年 —";

  return (
    <div className={`note-stats${open ? " open" : ""}`} data-testid="note-stats">
      <button
        type="button"
        className="note-stats-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={hasOccurrence ? "展开看每一处出现在哪一年、哪一篇" : "展开看分年统计"}
      >
        <span className="note-stat-pill">{headline}</span>
        {years.length > 0 && (
          <span className="note-stats-years">
            {years.slice(0, YEAR_PREVIEW).map(([year, count]) => (
              <i key={year}>
                {year}×{count}
              </i>
            ))}
            {years.length > YEAR_PREVIEW && <i>…</i>}
          </span>
        )}
        {stale && <span className="note-stat-stale">数据已更新</span>}
        <span className="note-stats-caret" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>

      {open && (
        <div className="note-stats-panel">
          {isGrammar && exam && (
            <div className="note-stats-block">
              <div className="note-stats-block-head">
                考点考查 <b>{exam.total}</b> 处 · 覆盖 <b>{exam.articleCount}</b> 篇
                {stats.pointId && (
                  <button type="button" className="btn small" onClick={() => onOpenPoint(stats.pointId!)}>
                    考点地图看完整命中 ↗
                  </button>
                )}
              </div>
              <div className="note-stats-years wide">
                {yearChips(exam.byYear).map(([year, count]) => (
                  <i key={year}>
                    {year}×{count}
                  </i>
                ))}
                {yearChips(exam.byYear).length === 0 && <em>暂无考查记录</em>}
              </div>
            </div>
          )}

          {noForms ? (
            <p className="note-stats-empty">这个考点以助词 / 活用为主，没有可字面检索的形式，只统计考查处数。</p>
          ) : !occur ? (
            <p className="note-stats-empty">这条笔记没有可检索的词形，未做出现统计。</p>
          ) : occur.total === 0 ? (
            <p className="note-stats-empty">
              真题里没有找到这个词形（单假名/单字不检索，词表未收录时按标题字面检索）。
            </p>
          ) : (
            <>
              <div className="note-stats-block-head">
                字面出现 <b>{occur.total}</b> 处 · 覆盖 <b>{occur.articleCount}</b> 篇
              </div>
              {hits && hits.length > 0 ? (
                <ul className="note-stats-list">
                  {hits.slice(0, HIT_PREVIEW).map((hit) => (
                    <li key={`${hit.articleId}-${hit.start}`}>
                      <button
                        type="button"
                        onClick={() => onJump(hit.articleId, hit.start, hit.end)}
                        title={`打开「${hit.title}」并定位到原句`}
                      >
                        <span className="note-stats-meta">
                          <b>{hit.year}</b>
                          <span>
                            {sectionLabel(hit.section)}
                            {hit.section === "reading" ? ` · 第 ${hit.passageIndex} 篇` : ""}
                          </span>
                        </span>
                        <HighlightedText
                          className="note-stats-sentence jp"
                          text={hit.sentence}
                          start={hit.start - hit.sentenceStart}
                          end={hit.end - hit.sentenceStart}
                        />
                        <span className="note-stats-open">查看原文 ↗</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="note-stats-empty">明细正在计算……</p>
              )}
              {hits && hits.length > HIT_PREVIEW && (
                <p className="note-stats-more">只列出前 {HIT_PREVIEW} 处，共 {hits.length} 处</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
