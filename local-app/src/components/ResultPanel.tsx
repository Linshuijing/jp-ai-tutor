import type { ExplainResponse, Selection } from "../types";
import AnalysisView from "./AnalysisView";
import CollectButton from "./CollectButton";
import { useCollectEnv } from "./collectContext";


interface Props {
  response: Exclude<ExplainResponse, { error: unknown }>;
  onClose: () => void;
  /** 就当前选区打开 AI 对话抽屉 */
  onAsk?: (selection: Selection) => void;
}


function ModeBadge({ mode }: { mode: "live" | "demo" }) {
  return (
    <span className={`badge mode-badge ${mode}`}>
      {mode === "live" ? "真实模型讲解" : "演示结果（非真实模型输出）"}
    </span>
  );
}


/** 笔记标题：句子过长时截断，正文里保留完整译文 */
function noteTitle(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 60 ? `${trimmed.slice(0, 60)}…` : trimmed;
}


export default function ResultPanel({ response, onClose, onAsk }: Props) {
  const { selection, mode, analysis } = response;
  const env = useCollectEnv();
  const canCollect = env.articleId !== null;
  return (
    <section className="result-panel" data-testid="result-panel" aria-label="拆解讲解">
      <header className="result-head">
        <div className="result-head-main">
          <span className="kicker">精读拆解</span>
          <span className="title">这一句</span>
          <ModeBadge mode={mode} />
        </div>
        <div className="result-head-actions">
          {canCollect && (
            <CollectButton
              label="收藏本句"
              defaultBook="grammar"
              draft={{
                title: noteTitle(selection.text),
                body: [
                  analysis.translationZh,
                  analysis.collocations?.length
                    ? `固定搭配：\n${analysis.collocations.map((c) => `${c.phrase}：${c.meaningZh}`).join("\n")}`
                    : "",
                  analysis.grammarPoints.length
                    ? `语法点：\n${analysis.grammarPoints.map((g) => `${g.expression}：${g.explanationZh}`).join("\n")}`
                    : "",
                ]
                  .filter(Boolean)
                  .join("\n"),
                source: env.sourceOf(selection),
              }}
              onSaved={env.onSaved}
            />
          )}
          {onAsk && (
            <button className="btn ghost" onClick={() => onAsk(selection)} data-testid="result-ask">
              就这句追问
            </button>
          )}
          <button className="btn quiet" onClick={onClose}>
            关闭
          </button>
        </div>
      </header>

      <blockquote className="selected-quote">{selection.text}</blockquote>

      <AnalysisView analysis={analysis} selectionText={selection.text} selection={selection} />

      <footer className="result-foot">已记入学习记录 · 可在「AI 答疑」里回看这条讲解</footer>
    </section>
  );
}
