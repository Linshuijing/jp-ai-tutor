import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(SCRIPT_DIR, '..');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function issue(report, severity, code, scope, message, details = {}) {
  report[severity].push({ code, scope, message, ...details });
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function countQuestions(articles) {
  return articles.reduce((total, article) => total + article.readingQuestions.length, 0);
}

function countBy(items, keyOf) {
  return items.reduce((counts, item) => {
    const key = keyOf(item);
    counts[key] = (counts[key] ?? 0) + 1;
    return counts;
  }, {});
}

function articleLevel(article) {
  const match = String(article.id ?? '').match(/jlpt-(n1|n2)-/i);
  return match ? match[1].toUpperCase() : null;
}

function articleSession(article) {
  const match = String(article.id ?? '').match(/jlpt-n[12]-(\d{4}-\d{2})-/i);
  return match ? match[1] : null;
}

function validateRange(range, paragraphs, report, scope) {
  if (!range || typeof range !== 'object') {
    issue(report, 'errors', 'RANGE_NOT_OBJECT', scope, '范围不是对象');
    return;
  }
  const p = range.p;
  const start = range.start;
  const end = range.end;
  if (!Number.isInteger(p) || p < 0 || p >= paragraphs.length) {
    issue(report, 'errors', 'RANGE_BAD_PARAGRAPH', scope, '段落下标超出范围', { range });
    return;
  }
  const length = paragraphs[p].length;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > length) {
    issue(report, 'errors', 'RANGE_BAD_OFFSET', scope, 'UTF-16 半开区间非法', { range, paragraphLength: length });
  }
}

function validateArticle(article, fileLabel, report, seenArticleIds, seenQuestionKeys) {
  const id = article?.id;
  const scope = `${fileLabel}:${id ?? '<missing-id>'}`;
  const incompleteLegacyPlaceholder = fileLabel === 'n2-reading.json'
    && article?.verificationStatus === 'ocr-needs-review'
    && (!text(article?.paperId) || !text(article?.readingKind) || !Array.isArray(article?.readingQuestions) || article.readingQuestions.length === 0);
  if (incompleteLegacyPlaceholder) {
    issue(report, 'warnings', 'ARTICLE_LEGACY_PLACEHOLDER', scope, '旧 N2 占位文章保留段落但尚未补齐可训练题目字段');
  }
  if (!text(id)) issue(report, 'errors', 'ARTICLE_ID_MISSING', scope, '文章缺少 id');
  if (id && seenArticleIds.has(id)) issue(report, 'errors', 'ARTICLE_ID_DUPLICATE', scope, '文章 id 重复');
  if (id) seenArticleIds.add(id);

  if (article?.section !== 'reading') issue(report, 'errors', 'ARTICLE_SECTION_INVALID', scope, '文章 section 必须为 reading');
  if (!Number.isInteger(article?.year) || article.year < 2010 || article.year > 2026) {
    issue(report, 'errors', 'ARTICLE_YEAR_INVALID', scope, '文章年份不在 2010—2026 范围');
  }
  if (!text(article?.paperId)) {
    if (incompleteLegacyPlaceholder) {
      report.pending.incompleteLegacy.push(id);
    } else issue(report, 'errors', 'ARTICLE_PAPER_MISSING', scope, '文章缺少 paperId');
  }
  if (!text(article?.readingKind)) {
    if (!incompleteLegacyPlaceholder) issue(report, 'errors', 'ARTICLE_KIND_MISSING', scope, '文章缺少 readingKind');
  }

  const paragraphs = article?.paragraphs;
  if (!Array.isArray(paragraphs) || paragraphs.length === 0 || paragraphs.some((paragraph) => !text(paragraph))) {
    issue(report, 'errors', 'ARTICLE_PARAGRAPHS_INVALID', scope, '文章 paragraphs 为空或包含空段落');
  }
  const safeParagraphs = Array.isArray(paragraphs) ? paragraphs : [];

  if (!Array.isArray(article?.readingQuestions) || article.readingQuestions.length === 0) {
    if (!incompleteLegacyPlaceholder) issue(report, 'errors', 'ARTICLE_QUESTIONS_MISSING', scope, '文章缺少 readingQuestions');
  }
  const questionNumbers = new Set();
  for (const question of article?.readingQuestions ?? []) {
    const questionScope = `${scope}#${question?.number ?? '<missing-number>'}`;
    if (!Number.isInteger(question?.number)) issue(report, 'errors', 'QUESTION_NUMBER_INVALID', questionScope, '题号必须是整数');
    if (questionNumbers.has(question?.number)) issue(report, 'errors', 'QUESTION_NUMBER_DUPLICATE', questionScope, '同一文章内题号重复');
    questionNumbers.add(question?.number);
    const key = `${id}#${question?.number}`;
    if (seenQuestionKeys.has(key)) issue(report, 'errors', 'QUESTION_KEY_DUPLICATE', questionScope, '题目键重复');
    seenQuestionKeys.add(key);
    if (!text(question?.stem)) issue(report, 'errors', 'QUESTION_STEM_MISSING', questionScope, '题干为空');
    if (!Array.isArray(question?.options) || question.options.length < 2 || question.options.length > 4 || question.options.some((option) => !text(option))) {
      issue(report, 'errors', 'QUESTION_OPTIONS_INVALID', questionScope, '选项必须是 2—4 个非空字符串');
    }
    if (!Number.isInteger(question?.answer) || question.answer < 1 || question.answer > (question.options?.length ?? 0)) {
      issue(report, 'errors', 'QUESTION_ANSWER_INVALID', questionScope, '答案下标超出选项范围');
    }
  }

  if (!Array.isArray(article?.sources) || article.sources.length === 0) {
    issue(report, 'warnings', 'ARTICLE_SOURCE_MISSING', scope, '文章没有来源记录');
    report.pending.sourceMissing.push(id);
  } else if (article.sources.some((source) => !text(source?.locator) || !text(source?.license))) {
    issue(report, 'warnings', 'ARTICLE_SOURCE_INCOMPLETE', scope, '来源缺少 locator 或 license');
    report.pending.sourceIncomplete.push(id);
  }

  const allowedStatuses = new Set(['verified', 'machine-reviewed', 'ocr-needs-review']);
  if (!allowedStatuses.has(article?.verificationStatus)) {
    issue(report, 'warnings', 'ARTICLE_STATUS_UNKNOWN', scope, '文章校验状态不在约定集合中', { status: article?.verificationStatus ?? null });
    report.pending.statusUnknown.push(id);
  }
  if (article?.verificationStatus === 'ocr-needs-review') report.pending.ocrNeedsReview.push(id);
  if (!Array.isArray(article?.annotations) || article.annotations.length === 0) report.pending.annotationGaps.push(id);
  if (!Array.isArray(article?.underlines) || article.underlines.length === 0) report.pending.underlineGaps.push(id);

  for (const [index, range] of (article?.underlines ?? []).entries()) {
    validateRange(range, safeParagraphs, report, `${scope}.underlines[${index}]`);
  }
  if (Array.isArray(article?.annotations)) {
    for (const [index, annotation] of article.annotations.entries()) {
      for (const field of ['range', 'anchor', 'span']) {
        if (annotation?.[field]) validateRange(annotation[field], safeParagraphs, report, `${scope}.annotations[${index}].${field}`);
      }
    }
  }
}

function collectQualityPending(quality, report) {
  for (const [paperId, paper] of Object.entries(quality?.papers ?? {})) {
    const issues = Array.isArray(paper?.issues) ? paper.issues : [];
    const conflicts = Array.isArray(paper?.conflicts) ? paper.conflicts : [];
    const corrections = Array.isArray(paper?.corrections) ? paper.corrections : [];
    if (issues.length || conflicts.length) {
      report.pending.qualityFlags.push({ paperId, issues, conflicts });
    }
    if (corrections.length) report.pending.qualityCorrections.push({ paperId, count: corrections.length });
  }
}

export function validateJlptData({ root = APP_ROOT } = {}) {
  const dataDir = path.join(root, 'data');
  const report = {
    schemaVersion: 1,
    generatedBy: 'scripts/validate-jlpt-v13.mjs',
    ok: false,
    errors: [],
    warnings: [],
    pending: {
      ocrNeedsReview: [],
      annotationGaps: [],
      underlineGaps: [],
      sourceMissing: [],
      sourceIncomplete: [],
      statusUnknown: [],
      incompleteLegacy: [],
      qualityFlags: [],
      qualityCorrections: []
    },
    summary: {}
  };

  let exams;
  let reading;
  let legacyN2;
  let quality;
  try {
    exams = readJson(path.join(dataDir, 'jlpt-exams.json'));
    reading = readJson(path.join(dataDir, 'jlpt-reading.json'));
    legacyN2 = readJson(path.join(dataDir, 'n2-reading.json'));
    quality = readJson(path.join(dataDir, 'jlpt-quality.json'));
  } catch (error) {
    issue(report, 'errors', 'DATA_LOAD_FAILED', 'data', error.message);
    report.ok = false;
    return report;
  }

  const examRows = Array.isArray(exams.exams) ? exams.exams : [];
  const readingRows = Array.isArray(reading.articles) ? reading.articles : [];
  const legacyRows = Array.isArray(legacyN2.articles) ? legacyN2.articles : [];
  if (exams.count !== examRows.length) issue(report, 'errors', 'EXAM_COUNT_MISMATCH', 'jlpt-exams.json', 'count 与 exams.length 不一致');
  if (reading.count !== readingRows.length) issue(report, 'errors', 'READING_COUNT_MISMATCH', 'jlpt-reading.json', 'count 与 articles.length 不一致');
  if (legacyN2.count !== legacyRows.length) issue(report, 'errors', 'N2_COUNT_MISMATCH', 'n2-reading.json', 'count 与 articles.length 不一致');

  const examIds = new Set();
  for (const exam of examRows) {
    const scope = `exam:${exam?.id ?? '<missing-id>'}`;
    if (!text(exam?.id)) issue(report, 'errors', 'EXAM_ID_MISSING', scope, '试卷缺少 id');
    if (examIds.has(exam?.id)) issue(report, 'errors', 'EXAM_ID_DUPLICATE', scope, '试卷 id 重复');
    examIds.add(exam?.id);
    if (!['N1', 'N2'].includes(exam?.level)) issue(report, 'errors', 'EXAM_LEVEL_INVALID', scope, '试卷等级必须是 N1 或 N2');
    if (!Number.isInteger(exam?.year) || ![2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026].includes(exam.year)) {
      issue(report, 'errors', 'EXAM_YEAR_INVALID', scope, '试卷年份不在支持范围');
    }
    if (!text(exam?.path) || !text(exam?.markdown)) issue(report, 'errors', 'EXAM_SOURCE_MISSING', scope, '试卷缺少原始路径或 Markdown');
  }

  const seenArticleIds = new Set();
  const seenQuestionKeys = new Set();
  for (const article of readingRows) validateArticle(article, 'jlpt-reading.json', report, seenArticleIds, seenQuestionKeys);
  for (const article of legacyRows) validateArticle(article, 'n2-reading.json', report, seenArticleIds, seenQuestionKeys);
  if (new Set(legacyRows.map((article) => article.paperId).filter(Boolean)).size > 0) {
    const legacyPaperIds = new Set(legacyRows.map((article) => article.paperId).filter(Boolean));
    const newPaperIds = new Set(readingRows.map((article) => article.paperId).filter(Boolean));
    for (const paperId of legacyPaperIds) {
      if (newPaperIds.has(paperId)) issue(report, 'errors', 'N2_PAPER_OVERLAP', `paper:${paperId}`, '两个 N2 数据文件重复覆盖同一试卷');
    }
  }

  collectQualityPending(quality, report);
  const levels = countBy(examRows, (exam) => exam.level);
  const readingLevels = countBy(readingRows, (article) => articleLevel(article) ?? 'unknown');
  const readingKinds = countBy([...readingRows, ...legacyRows], (article) => article.readingKind ?? 'unknown');
  report.summary = {
    exams: { total: examRows.length, byLevel: levels },
    structuredReading: {
      totalArticles: readingRows.length,
      totalQuestions: countQuestions(readingRows),
      byLevel: {
        N1: {
          articles: readingRows.filter((article) => articleLevel(article) === 'N1').length,
          questions: countQuestions(readingRows.filter((article) => articleLevel(article) === 'N1'))
        },
        N2: {
          articles: readingRows.filter((article) => articleLevel(article) === 'N2').length,
          questions: countQuestions(readingRows.filter((article) => articleLevel(article) === 'N2'))
        }
      },
      byIdLevel: readingLevels,
      kinds: readingKinds
    },
    legacyN2: {
      articles: legacyRows.length,
      questions: countQuestions(legacyRows),
      verified: legacyRows.filter((article) => article.verificationStatus === 'verified').length,
      ocrNeedsReview: legacyRows.filter((article) => article.verificationStatus === 'ocr-needs-review').length,
      incompletePlaceholders: report.pending.incompleteLegacy.length
    },
    crossFileArticleIds: seenArticleIds.size,
    crossFileQuestionKeys: seenQuestionKeys.size,
    annotationCoverage: {
      jlptReadingArticles: readingRows.filter((article) => (article.annotations ?? []).length > 0).length,
      jlptReadingTotal: readingRows.length,
      legacyN2Articles: legacyRows.filter((article) => (article.annotations ?? []).length > 0).length,
      legacyN2Total: legacyRows.length
    },
    qualityPaperCount: Object.keys(quality?.papers ?? {}).length,
    qualityBenchmark: quality?.benchmark ?? null
  };
  report.ok = report.errors.length === 0;
  return report;
}

function list(items, mapper = (item) => item) {
  if (!items.length) return '- 无';
  return items.map((item) => `- ${mapper(item)}`).join('\n');
}

export function renderReviewMarkdown(report) {
  const s = report.summary;
  const pending = report.pending;
  const qualityFlags = pending.qualityFlags
    .map((entry) => `- **${entry.paperId}**：${entry.issues.length} 条问题，${entry.conflicts.length} 条答案冲突`)
    .join('\n') || '- 无';
  const qualityCorrections = pending.qualityCorrections
    .map((entry) => `- **${entry.paperId}**：${entry.count} 条自动修正，建议抽查原卷`)
    .join('\n') || '- 无';
  return `# JLPT N1/N2 V1.3 数据校验与待复核清单

生成脚本：local-app/scripts/validate-jlpt-v13.mjs

## 校验结论

- 结构校验：${report.ok ? '通过' : '未通过'}
- 阻塞错误：${report.errors.length}
- 非阻塞警告：${report.warnings.length}
- 原始试卷：${s.exams.total} 份，N1 ${s.exams.byLevel.N1 ?? 0} 份，N2 ${s.exams.byLevel.N2 ?? 0} 份
- 结构化阅读：${s.structuredReading.totalArticles} 篇，${s.structuredReading.totalQuestions} 道题
- N1：${s.structuredReading.byLevel.N1.articles} 篇，${s.structuredReading.byLevel.N1.questions} 道题
- N2 新数据：${s.structuredReading.byLevel.N2.articles} 篇，${s.structuredReading.byLevel.N2.questions} 道题
- N2 2010—2012 补充数据：${s.legacyN2.articles} 篇，${s.legacyN2.questions} 道题，其中 verified ${s.legacyN2.verified} 篇，OCR 待复核 ${s.legacyN2.ocrNeedsReview} 篇

## 阻塞错误

${list(report.errors, (entry) => `${entry.code} ${entry.scope} ${entry.message}`)}

## 需要优先复核的文章

### OCR 待复核

${list(pending.ocrNeedsReview)}

### 来源缺失或不完整

${list([...pending.sourceMissing, ...pending.sourceIncomplete])}

### 状态未登记

${list(pending.statusUnknown)}

### 旧 N2 占位文章

这些记录保留了原始段落，但题目和篇型字段还没有补齐，暂不计入可训练题目。

${list(pending.incompleteLegacy)}

## 质量报告中的问题

以下问题来自 jlpt-quality.json，不会被静默改写。

${qualityFlags}

## 已发生自动修正的试卷

这些试卷已有 OCR 或版面修正，建议抽样对照原卷。

${qualityCorrections}

## 精读标注覆盖缺口

没有标注不代表文章不可读，只表示还没有完成逐句或逐词精读层的标注。

- jlpt-reading.json 有标注文章：${s.annotationCoverage.jlptReadingArticles}/${s.annotationCoverage.jlptReadingTotal}
- n2-reading.json 有标注文章：${s.annotationCoverage.legacyN2Articles}/${s.annotationCoverage.legacyN2Total}
- 未标注文章完整 ID 已写入校验 JSON 的 pending.annotationGaps
- 没有原卷下划线的文章完整 ID 已写入校验 JSON 的 pending.underlineGaps

## 复核顺序

1. 先处理 OCR 待复核和答案冲突。
2. 再抽查质量报告中有自动修正的文章。
3. 最后按学习使用频率补逐句、词汇、语法和搭配标注。

## 运行方式

~~~bash
cd local-app
npm run jlpt:validate
~~~

脚本只读四份数据文件，生成校验 JSON 和本清单，不会修改原始题目数据。
`;
}

function main() {
  const report = validateJlptData();
  const outputDir = path.join(APP_ROOT, 'data');
  const docsDir = path.resolve(APP_ROOT, '..', 'docs');
  const reviewMarkdown = renderReviewMarkdown(report).replace(/\n+$/, '');
  fs.writeFileSync(path.join(outputDir, 'jlpt-v13-validation.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.mkdirSync(docsDir, { recursive: true });
  fs.writeFileSync(path.join(docsDir, 'JLPT-V1.3数据校验与待复核清单.md'), `${reviewMarkdown}\n`, 'utf8');
  console.log(JSON.stringify({
    ok: report.ok,
    errors: report.errors.length,
    warnings: report.warnings.length,
    exams: report.summary.exams,
    reading: report.summary.structuredReading,
    legacyN2: report.summary.legacyN2,
    pending: {
      ocrNeedsReview: report.pending.ocrNeedsReview.length,
      qualityFlags: report.pending.qualityFlags.length,
      annotationGaps: report.pending.annotationGaps.length,
      underlineGaps: report.pending.underlineGaps.length
    }
  }, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
