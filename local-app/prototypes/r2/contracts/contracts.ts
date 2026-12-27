export type Usage = { entryId: string; usageId: string; usageVersion: number }
export type LegacyAlias = {
  namespace: string
  legacyKey: string
  mappingVersion: number
} & (
  | { state: "verified"; target: Usage }
  | { state: "pending"; candidates: readonly Usage[] }
)

export type ArticleRef = { articleId: string; articleVersion: string }
export type Snapshot = ArticleRef & {
  paragraphs: readonly [string, ...string[]]
  materialFamilyId: string
  rights: { uses: readonly string[]; basis: string | null }
}
export type Span = { p: number; start: number; end: number; quote: string }
export type Spans = readonly [Span, ...Span[]]
export type Anchor = ArticleRef & { raw: Spans; expanded: Spans }
export type ArticleSpan = Omit<Span, "p">

export type Seen = "yes" | "no" | "unknown"
export type Exposure = Record<"demo" | "hint" | "translation" | "answer" | "repeat", Seen>
export type Application = {
  kind: "application"
  mode: "ai-reading" | "translation"
  verdict: "correct" | "incorrect" | "partial" | "unknown"
  exposure: Exposure
}
export type Memory = {
  kind: "memory"
  mode: "flash" | "recall"
  grade: 1 | 2 | 3 | 4
  exposure: Exposure
}
export type Evidence = Application | Memory
export type StudyEvent = {
  schemaVersion: 1
  ownerId: string
  eventId: string
  attemptId: string
  target: Usage
  occurredAtMs: number
  policyVersion: number
  anchor?: Anchor
  evidence: Evidence
}
export type ApplyMemory = {
  event: StudyEvent & { evidence: Memory }
  expectedRevision: number
}
