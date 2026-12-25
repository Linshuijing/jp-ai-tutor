export interface Point {
  reference?: { url: string; label: string };
  id: string; kind: "词汇" | "语法"; term: string; reading: string; meaning: string; note: string; example: string;
}
export interface Lesson {
  id: string; level: string; title: string; topic: string; text: string;
  paragraphs: string[]; points: Point[]; audio: string;
}
export interface Question {
  id: string; lessonId: string; kind: Point["kind"] | "阅读" | "听力"; term: string;
  stem: string; quote: string; options: string[]; answer: string; reason: string;
}
export const levels: string[];
export const sources: [string, string][];
export const lessons: Lesson[];
export function lookup(lesson: Lesson, start: number, end: number): (Point & {direct:boolean})[];
export function questionsFor(lesson: Lesson): Question[];
export function shuffle(options: string[]): string[];
