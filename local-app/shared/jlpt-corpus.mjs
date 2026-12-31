import { createHash } from 'node:crypto'

// Do not concatenate OCR paper placeholders with the passages they describe.
export function readingUnits(legacy, current, n3 = []) {
  return [...legacy, ...current, ...n3].filter((a) => a?.paperId && a.readingKind && a.readingQuestions?.length)
}

export const examKey = (a) => a.id.slice(5, 15).toUpperCase()

// Version all text, question order, answer positions and layout cues together.
// Only send fields required for local study. No source paths or raw audit data.
export function editionUnit(a) {
  const unit = {
    id: a.id,
    exam: examKey(a),
    title: a.title,
    kind: a.readingKind,
    paragraphs: a.paragraphs,
    tables: a.tables,
    annotations: a.annotations,
    underlines: a.underlines,
    verificationStatus: a.verificationStatus,
    questions: a.readingQuestions.map(({ number, stem, options, answer }) => ({
      number,
      stem,
      options,
      answer,
    })),
  }
  const version = createHash('sha256').update(JSON.stringify(unit)).digest('hex')
  return { ...unit, version }
}

export function auditSummary(report) {
  const { summary, pending } = report
  const flags = {}
  for (const { paperId, issues, conflicts, referenceDifferences } of pending.qualityFlags) {
    flags[paperId] = {
      issues: issues.length,
      conflicts: conflicts.length,
      referenceQuestions: referenceDifferences.map((r) => r.number),
      sources: [],
    }
  }
  for (const { articleId } of pending.sourceFlags) {
    const key = examKey({ id: articleId })
    const item = (flags[key] ??= { issues: 0, conflicts: 0, referenceQuestions: [], sources: [] })
    item.sources.push(articleId)
  }
  return {
    ok: report.ok,
    errors: report.errors.length,
    warnings: report.warnings.length,
    exams: summary.exams,
    reading: summary.runtimeReading,
    flags,
    archived: summary.archivedPlaceholders,
    sourceWarnings: pending.sourceFlags.length,
    flaggedPapers: Object.keys(flags).length,
  }
}
