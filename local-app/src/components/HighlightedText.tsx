interface Props {
  text: string;
  /** 命中在 `text` 里的起止（相对偏移，可为负/越界，内部会夹紧） */
  start: number;
  end: number;
  className?: string;
}


/**
 * 展示句：只切分文本、不增删字符，保证 `textContent` 与原文逐字相同。
 * 划词卡片与笔记本明细共用，避免两处高亮实现漂移。
 */
export default function HighlightedText({ text, start, end, className }: Props) {
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  return (
    <span className={className ?? "jp"}>
      {text.slice(0, from)}
      <mark>{text.slice(from, to)}</mark>
      {text.slice(to)}
    </span>
  );
}
