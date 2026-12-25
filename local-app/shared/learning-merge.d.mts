export function mergeQuiz(current: unknown, incoming: unknown): { v: 1; records: Record<string, any> };

export function mergeExplain(current: unknown, incoming: unknown): { v: 1; byArticle: Record<string, any> };

export function mergeChat(current: unknown, incoming: unknown): { v: 1; byArticle: Record<string, any> };

export function parseJsonOrNull(raw: unknown): any | null;
