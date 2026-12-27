// Local structural copy of the shared v1 boundary. Reading does not create StudyEvents.
export type Usage = { entryId: string; usageId: string; usageVersion: number }
export type LegacyAlias = { namespace: string; legacyKey: string; mappingVersion: number } & (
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
export type Kind = "sentence" | "word" | "form" | "phrase" | "grammar"
export type Occurrence = {
  occurrenceId: string
  kind: Kind
  label: string
  scope: Spans
  /** Explicit interactive marks. Omit for legacy, continuous references. */
  anchors?: Spans
  legacyAlias?: LegacyAlias
}
export type Annotations = ArticleRef & { occurrences: readonly Occurrence[] }
export type Request = ArticleRef & {
  raw: Spans
  mode?: "original" | "grammar"
  /** Legacy range fallback only. */
  threshold?: number
}
export type Reason = "sentence-exact" | "grammar-anchor" | "grammar-range" |
  "word-exact" | "phrase-exact" | "grammar-exact" | "form-exact" |
  "word-completion" | "overlap-only"
export type Candidate = Occurrence & {
  reason: Reason
  /** Only copied from a verified mapping. */
  target?: Usage
}
export type Result =
  | { status: "invalid" | "stale"; reason: string }
  | { status: "unavailable" | "ambiguous"; candidates: Candidate[] }
  | { status: "matched"; primary: Candidate; candidates: Candidate[]; anchor: Anchor }
export function resolveSelection(snapshot: Snapshot, data: Annotations, request: Request): Result
