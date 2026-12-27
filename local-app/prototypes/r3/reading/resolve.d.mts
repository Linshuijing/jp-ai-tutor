import type { Snapshot, Span, Spans } from "../../r2/contracts/contracts.js"

export type Candidate = {
  lemma: string
  reading?: string
  pos?: string
  construction?: string
  expanded: Spans
  markers: readonly Span[]
  scope: Spans
  signals: string[]
}

export type Analysis = {
  status: "matched" | "ambiguous" | "refused"
  candidates: Candidate[]
}

export function analyze(input: { snapshot: Snapshot; raw: Spans }): Analysis
