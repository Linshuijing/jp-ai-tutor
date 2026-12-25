import type { Card } from "ts-fsrs";
import type { Question } from "../../shared/jlpt.mjs";

export type Mode = "choice" | "recall" | "cloze" | "kana" | "dictation" | "order" | "translation" | "flash" | "answer";
export type Attempt = { at: number; choice: string; correct: boolean; grade: number; due: number; mode?: Mode };
export function recordAttempt(progress: Progress, id: string, choice: string, grade: number, at: number, mode: Mode): Progress;
export type Entry = { marked?: boolean; card?: Card; attempts?: Attempt[] };
export type Progress = Record<string, Entry>;
export function latest(entry?: Entry): Attempt | undefined;
export function record(progress: Progress, question: Question, choice: string, confidence: number, at: number): Progress;
export function reviewQueue(questions: Question[], progress: Progress, now: number): Question[];
