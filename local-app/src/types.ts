export interface ArticleSource {
  url: string;
  locator: string;
  access: string;
  license: string;
}


/** 单题：题干 + 四个选项，只读展示，不含答案。完型与阅读共用。 */
export interface QuestionItem {
  number: number; // 203 完型 1..20、阅读 21..40，JLPT 按场次编号
  evidence?: string;
  answer?: 1 | 2 | 3 | 4 | null;
  stem: string;
  options: string[]; // 恒 4 项，顺序对应 A/B/C/D
}


/** 兼容旧命名：完型填空（Ⅰ.基礎知識）的单题 */
export type ClozeQuestion = QuestionItem;


/** 真题客观题的单题答案：字母、选项原文，均由公开解析资料逐题核对 */
export interface ExamAnswerItem {
  articleId: string;
  number: number;
  letter: string; // A—D
  option: string; // 正确选项原文，便于不依赖字母也能核对
}


/** 某一年答案的来源与可信度 */
export interface ExamAnswerYearMeta {
  confidence: "high" | "medium";
  sources: string[];
  note?: string;
  readingLetters?: string; // 文章有题未录入时保留答案串备查
}


/** GET /api/exam-answers 的响应 */
export interface ExamAnswersData {
  version: number;
  generatedAt: string;
  note: string;
  disclaimer: string;
  totalQuestions: number;
  years: Record<string, {
    year: number;
    meta: ExamAnswerYearMeta;
    answers: Record<string, ExamAnswerItem>; // key = `${articleId}:${number}`
  }>;
}


/** 原卷下划线：偏移基于 paragraphs[p]，UTF-16 左闭右开；只用于展示，不参与讲解坐标 */
export interface UnderlineRange {
  p: number; // 段落下标
  start: number;
  end: number;
}


export interface Article {
  id: string;
  exam: string;
  year: number;
  section: string;
  paperId?: string;
  readingKind?: string;
  annotations?: number[];
  tables?: { p:number; columns:number; rows:number }[];
  passageIndex: number;
  title: string;
  paragraphs: string[];
  verificationStatus: string;
  sources: ArticleSource[];
  notes: string[];
  isDemo?: boolean;
  demoSelection?: Selection;
  clozeQuestions?: QuestionItem[];
  readingQuestions?: QuestionItem[];
  underlines?: UnderlineRange[];
  /** pdf-vector：原卷 PDF 矢量下划线；stem-quote：题干引用还原；section-b：日译汉整句 */
  underlineSource?: "manual" | "pdf-vector" | "stem-quote" | "section-b";
}


export interface Selection {
  text: string;
  start: number;
  end: number;
}


/**
 * 对话里被引用的选区：在 Selection 之上多一个「词/句」判据。
 * kind 只影响默认提问与快捷问题，不进入服务端校验。
 */
export interface ChatFocus extends Selection {
  kind: "word" | "sentence";
}


export interface Token {
  text: string;
  start: number;
  end: number;
  reading: string | null;
  lemma: string | null;
  pos: string | null;
  meaningZh: string | null;
  conjugationZh: string | null;
}


export interface StructureItem {
  text: string;
  start: number;
  end: number;
  roleZh: string;
  explanationZh: string;
}


export interface GrammarPoint {
  expression: string;
  start: number;
  end: number;
  explanationZh: string;
}


/** 固定搭配 / 惯用词组：整体有固定意思，不能逐词直译 */
export interface Collocation {
  phrase: string;
  start: number;
  end: number;
  reading: string | null;
  meaningZh: string;
  usageZh: string;
}


export interface Analysis {
  translationZh: string;
  tokens: Token[];
  structure: StructureItem[];
  grammarPoints: GrammarPoint[];
  /** 固定搭配；旧讲解记录里没有该字段，渲染时按空数组处理 */
  collocations: Collocation[];
  notes: string[];
}


export interface ExplainSuccess {
  articleId: string;
  selection: Selection;
  mode: "live" | "demo";
  analysis: Analysis;
}


export interface ExplainFailure {
  error: { code: string; message: string };
}


export type ExplainResponse = ExplainSuccess | ExplainFailure;


/** 规范正文 = paragraphs.join("\n\n")；题目块与可讲解文本由 shared/explain-text.mjs 统一提供 */
export {
  canonicalText,
  explainText,
  questionBlock,
  questionLayout,
  questionsOf,
  bodyLength,
  quizStart,
  isQuizOffset,
  isWordSelection,
} from "../shared/explain-text.mjs";

