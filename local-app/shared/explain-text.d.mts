export interface QuestionLike {
  number: number;
  stem: string;
  options: string[];
}

export interface QuestionOptionLayout {
  label: string;
  labelBase: number;
  text: string;
  textBase: number;
}

export interface QuestionLayoutItem {
  number: number;
  numberText: string;
  numberBase: number;
  stem: string;
  stemBase: number;
  options: QuestionOptionLayout[];
}

export interface QuestionLayout {
  start: number;
  questions: QuestionLayoutItem[];
}

export interface ArticleLike {
  paragraphs: string[];
  clozeQuestions?: QuestionLike[];
  readingQuestions?: QuestionLike[];
}

export function canonicalText(a: Pick<ArticleLike, "paragraphs">): string;
export function questionsOf(a: ArticleLike): QuestionLike[];
export function questionBlock(a: ArticleLike): string;
export function explainText(a: ArticleLike): string;
export function bodyLength(a: Pick<ArticleLike, "paragraphs">): number;
export function quizStart(a: ArticleLike): number;
export function isQuizOffset(a: ArticleLike, offset: number): boolean;
export function isWordSelection(text: string): boolean;
export function questionLayout(a: ArticleLike): QuestionLayout;
