import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Selection } from "../types";
import type { LexiconHit } from "../lib/lexicon";
import type { Occurrence } from "../lib/occurrences";
import { countByYear } from "../lib/occurrences";
import { sectionLabel, type PointTerm } from "../lib/points";
import CollectButton from "./CollectButton";
import { useCollectEnv } from "./collectContext";
import HighlightedText from "./HighlightedText";


export interface WordCardState {
  /** 卡片对应的正文选区，用于「问 AI」时把词作为引文传入 */
  selection: Selection;
  text: string;
  hits: LexiconHit[];
  /** 选区里出现的考点（字面形式反查），可跳到考点地图 */
  points: PointTerm[];
  /** 选区在视口中的位置（用于把卡片贴在选区旁边） */
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
}


interface Props {
  card: WordCardState | null;
  /** 「AI 详解」：走 /api/explain 的结构化讲解 */
  onExplain: () => void;
  /** 「问 AI」：把这张卡片的词作为引文带进对话 */
  onAsk: (selection: Selection) => void;
  onClose: () => void;
  /** 「历年出现」：在全部真题里检索该词的各种词形（同步、纯本地） */
  occurrencesOf: (text: string, selection: Selection) => Occurrence[] | null;
  /** 点某处出现 → 跳到那篇文章并高亮 */
  onJump: (articleId: string, start: number, end: number) => void;
  /** 「问 AI 用法」：把检索到的历年句子一并带给模型 */
  onAskUsage: (word: string, hits: Occurrence[]) => void;
  /** 「历年出现」展开状态变化：展开后卡片钉住，点卡片外与滚动页面都不再收起 */
  onPinnedChange?: (pinned: boolean) => void;
}


const GAP = 10;
const MARGIN = 8;
/** 历年出现最多列几条 */
const OCC_PREVIEW = 12;


/** 展示句里把命中的词形加亮（只切分文本、不增删字符） */
function Sentence({ hit }: { hit: Occurrence }) {
  return (
    <HighlightedText
      className="wp-occ-sentence jp"
      text={hit.sentence}
      start={hit.start - hit.sentenceStart}
      end={hit.end - hit.sentenceStart}
    />
  );
}


/**
 * 划词翻译卡片：展示本地词表命中的读音 / 词性 / 中文释义。
 * 纯展示组件，数据由 App 查表后传入，自身不发请求。
 * 卡片上还能：收入笔记本、看这个词在历年真题里的出现、跳到所属考点。
 */
export default function WordPopover({ card, onExplain, onAsk, onClose, occurrencesOf, onJump, onAskUsage, onPinnedChange }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const env = useCollectEnv();
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  /** 「历年出现」面板：null = 未展开。展开后卡片钉住（点外部/滚页面不收起） */
  const [occ, setOcc] = useState<Occurrence[] | null>(null);
  /** 卡片出现（或换词）那一刻的页面滚动位置：钉住后滚动页面要按差值跟着选区走 */
  const scrollBaseRef = useRef({ x: 0, y: 0 });
  const shownCardRef = useRef<WordCardState | null>(null);

  const place = useCallback(() => {
    const el = ref.current;
    if (!el || !card) return;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    // card.rect 是弹出时的视口坐标；页面滚动过就用差值换回当前视口，避免卡片脱位
    const dx = window.scrollX - scrollBaseRef.current.x;
    const dy = window.scrollY - scrollBaseRef.current.y;
    const anchor = {
      left: card.rect.left - dx,
      right: card.rect.right - dx,
      top: card.rect.top - dy,
      bottom: card.rect.bottom - dy,
      width: card.rect.width,
    };
    const maxLeft = Math.max(MARGIN, window.innerWidth - width - MARGIN);
    // 水平：以选区中线居中，再夹到视口内
    let left = anchor.left + anchor.width / 2 - width / 2;
    left = Math.min(Math.max(left, MARGIN), maxLeft);

    // 垂直：优先放在选区下方，空间不足则翻到上方，最后兜底夹进视口
    let top = anchor.bottom + GAP;
    if (top + height > window.innerHeight - MARGIN) {
      const above = anchor.top - GAP - height;
      top = above >= MARGIN ? above : window.innerHeight - height - MARGIN;
    }
    top = Math.min(Math.max(top, MARGIN), Math.max(MARGIN, window.innerHeight - height - MARGIN));
    setPos({ left: Math.round(left), top: Math.round(top) });
  }, [card]);

  useLayoutEffect(() => {
    if (!card) {
      shownCardRef.current = null;
      setPos(null);
      setOcc(null);
      return;
    }
    if (shownCardRef.current !== card) {
      // 换了一个词：重新记滚动基准，上一份「历年出现」作废（否则会挂着上一个词的结果）
      shownCardRef.current = card;
      scrollBaseRef.current = { x: window.scrollX, y: window.scrollY };
      setOcc(null);
    }
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
    // 展开历年出现会改变高度，需要重新贴位
  }, [card, occ, place]);

  const pinned = occ !== null;

  // 把钉住状态交给 App：钉住时它不再因「点空白」「滚动页面」收起卡片
  useEffect(() => {
    onPinnedChange?.(pinned);
  }, [pinned, onPinnedChange]);

  // 卡片卸载（切视图等）时一定要解除钉住，否则外部点击会永久失效
  useEffect(() => () => onPinnedChange?.(false), [onPinnedChange]);

  // 钉住后页面还能滚：按滚动差重新贴位，让卡片跟着选区一起走
  useEffect(() => {
    if (!card || !pinned) return;
    const onPageScroll = (event: Event) => {
      // 卡片内 .word-pop-scroll（历年出现列表）自己的滚动不参与贴位
      if (event.target instanceof Element) return;
      place();
    };
    window.addEventListener("scroll", onPageScroll, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", onPageScroll, true);
  }, [card, pinned, place]);

  if (!card) return null;

  const word = card.hits[0]?.surface ?? card.text;
  const canCollect = env.articleId !== null;
  const collectBody = card.hits
    .map((hit) =>
      hit.entry
        ? `${hit.surface}${hit.entry.reading ? `［${hit.entry.reading}］` : ""}${hit.entry.pos ? `（${hit.entry.pos}）` : ""}：${hit.entry.zh}${
            hit.entry.lemma !== hit.surface ? `\n原形：${hit.entry.lemma}` : ""
          }`
        : `${hit.surface}：词表未收录`,
    )
    .join("\n");
  const byYear = occ ? Object.entries(countByYear(occ)).sort((a, b) => Number(b[0]) - Number(a[0])) : [];

  return (
    <div
      ref={ref}
      className={`word-pop${occ ? " has-occ" : ""}`}
      role="dialog"
      aria-label="划词翻译"
      data-testid="word-pop"
      // 点卡片里的按钮时不要让浏览器清掉正文选区，否则卡片会立刻收起
      onMouseDown={(event) => {
        if ((event.target as Element).closest("button")) event.preventDefault();
      }}
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" }}
    >
      <div className="word-pop-scroll">
        <div className="word-pop-list">
          {card.hits.map((hit, index) => (
            <div className="word-pop-item" key={`${hit.surface}-${index}`}>
              <div className="word-pop-head">
                <span className="word-pop-surface">{hit.surface}</span>
                {hit.start < 0 && (
                  <span className="word-pop-context" title="按完整词形匹配，命中词形包含选区前的文字">
                    含前文
                  </span>
                )}
                {hit.entry?.reading && hit.entry.reading !== hit.surface && (
                  <span className="word-pop-reading">{hit.entry.reading}</span>
                )}
                {hit.entry?.pos && <span className="word-pop-pos">{hit.entry.pos}</span>}
              </div>
              {hit.entry ? (
                <>
                  {hit.entry.lemma !== hit.surface && (
                    <div className="word-pop-lemma">原形：{hit.entry.lemma}</div>
                  )}
                  <div className="word-pop-zh">{hit.entry.zh}</div>
                </>
              ) : (
                <div className="word-pop-zh missing">词表未收录</div>
              )}
            </div>
          ))}
        </div>

        {card.points.length > 0 && (
          <div className="word-pop-points" data-testid="word-pop-points">
            考点：
            {card.points.map((point) => (
              <button key={point.id} type="button" className="jp" onClick={() => env.onOpenPoint(point.id)} title="在考点地图里查看这个考点">
                {point.name} ↗
              </button>
            ))}
          </div>
        )}

        {occ && (
          <div className="wp-occ" data-testid="word-occ">
            <div className="wp-occ-head">
              历年出现 <b>{occ.length}</b> 处
              <span className="wp-occ-years">
                {byYear.slice(0, 6).map(([year, count]) => (
                  <i key={year}>
                    {year}×{count}
                  </i>
                ))}
              </span>
            </div>
            {occ.length === 0 ? (
              <p className="wp-occ-empty">历年真题里没有找到这个词的词形（只有一个假名的词不做检索）。</p>
            ) : (
              <ul className="wp-occ-list">
                {occ.slice(0, OCC_PREVIEW).map((hit) => (
                  <li key={`${hit.articleId}-${hit.start}`}>
                    <button
                      type="button"
                      onClick={() => onJump(hit.articleId, hit.start, hit.end)}
                      title={`点击打开「${hit.title}」并定位到原句`}
                    >
                      <span className="wp-occ-meta">
                        <b>{hit.year}</b>
                        <span>
                          {sectionLabel(hit.section)}
                          {hit.section === "reading" ? ` · 第 ${hit.passageIndex} 篇` : ""}
                        </span>
                        {hit.current ? <em>本篇</em> : null}
                      </span>
                      <Sentence hit={hit} />
                      <span className="wp-occ-open">查看原文 ↗</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {occ.length > OCC_PREVIEW && <p className="wp-occ-more">只列出前 {OCC_PREVIEW} 处</p>}
            {occ.length > 0 && (
              <button type="button" className="btn small primary wp-occ-ask" onClick={() => onAskUsage(word, occ)}>
                问 AI：这些句子里的用法
              </button>
            )}
          </div>
        )}
      </div>
      <div className="word-pop-foot">
        <span className="word-pop-note">离线词表</span>
        <span className="word-pop-actions">
          <button type="button" className="btn small" onClick={onExplain}>
            AI 详解
          </button>
          <button type="button" className="btn small" onClick={() => onAsk(card.selection)}>
            问 AI
          </button>
          {canCollect && (
            <CollectButton
              className="small"
              label="收藏"
              defaultBook="vocab"
              draft={{ title: word, body: collectBody, source: env.sourceOf(card.selection) }}
              onSaved={env.onSaved}
            />
          )}
          <button
            type="button"
            className={`btn small ${occ ? "on" : ""}`}
            data-testid="word-pop-occ"
            aria-expanded={occ !== null}
            onClick={() => setOcc(occ ? null : (occurrencesOf(card.text, card.selection) ?? []))}
          >
            历年出现
          </button>
        </span>
        <button type="button" className="word-pop-close" onClick={onClose} aria-label="关闭划词翻译">
          ×
        </button>
      </div>
    </div>
  );
}
