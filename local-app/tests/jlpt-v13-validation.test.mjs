import test from 'node:test';
import assert from 'node:assert/strict';
import { validateJlptData } from '../scripts/validate-jlpt-v13.mjs';

const report = validateJlptData();

test('V1.3 JLPT source files pass structural validation', () => {
  assert.equal(report.ok, true, report.errors.map((error) => `${error.code}: ${error.message}`).join('\n'));
  assert.deepEqual(report.summary.exams.byLevel, { N1: 32, N2: 32, N3: 31 });
  assert.equal(report.summary.structuredReading.totalArticles, 654);
  assert.equal(report.summary.structuredReading.totalQuestions, 1309);
  assert.deepEqual(report.summary.structuredReading.byLevel.N1, { articles: 360, questions: 774 });
  assert.deepEqual(report.summary.structuredReading.byLevel.N2, { articles: 294, questions: 535 });
  assert.deepEqual(report.summary.legacyN2, { articles: 92, questions: 126, verified: 66, ocrNeedsReview: 26, incompletePlaceholders: 26 });
});

test('V1.3 review report keeps review gaps explicit', () => {
  assert.equal(report.pending.ocrNeedsReview.length, 26);
  assert.equal(report.pending.sourceFlags.length, 3);
  assert.equal(report.summary.archivedPlaceholders, 26);
  assert.equal(report.summary.runtimeReading.withTables, 81);
  assert.equal(report.summary.runtimeReading.withFootnotes, 379);
  assert.equal(report.summary.runtimeReading.totalArticles, 968);
  assert.equal(report.summary.runtimeReading.totalQuestions, 1931);
  assert.ok(report.pending.qualityFlags.length > 0);
  assert.ok(report.summary.qualityPaperCount >= 64);
});
