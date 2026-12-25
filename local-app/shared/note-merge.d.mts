export type NoteKindLike = "word" | "grammar" | "text";

export const NOTE_KINDS: NoteKindLike[];

export function noteIdentity(note: { book?: string; key?: string; title?: string }): string;

export function mergeNoteGroup<T extends { id: string; createdAt: number }>(
  notes: T[],
): { note: T; absorbedIds: string[] };

export function duplicateNoteGroups<T extends { book?: string; key?: string; title?: string }>(notes: T[]): T[][];
