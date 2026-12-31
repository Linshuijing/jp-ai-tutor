import fs from 'node:fs';
import { n3Kind, n3Sessions, n3Status } from '../shared/n3.mjs';
import { readingUnits, examKey } from '../shared/jlpt-corpus.mjs';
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
  return articles.reduce((total, article) => total + (Array.isArray(article.readingQuestions) ? article.readingQuestions.length : 0), 0);
}

function countBy(items, keyOf) {
  return items.reduce((counts, item) => {
    const key = keyOf(item);
    counts[key] = (counts[key] ?? 0) + 1;
    return counts;
  }, {});
}

function articleLevel(article) {
  const match = String(article.id ?? '').match(/jlpt-(n1|n2|n3)-/i);
  return match ? match[1].toUpperCase() : null;
}

function articleSession(article) {
  const match = String(article.id ?? '').match(/jlpt-n[123]-(\d{4}-\d{2})-/i);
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
  const length = paragraphs[p]?.length ?? 0;
  const split = i => /[\uDC00-\uDFFF]/.test(paragraphs[p]?.[i] ?? '');
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > length || split(start) || split(end)) {
    issue(report, 'errors', 'RANGE_BAD_OFFSET', scope, 'UTF-16 半开区间非法', { range, paragraphLength: length });
  }
}

function validateArticle(article, fileLabel, report, seenArticleIds, seenQuestionKeys) {
  const id = article?.id;
  const scope = `${fileLabel}:${id ?? '<missing-id>'}`;
  const incompleteLegacyPlaceholder = fileLabel === 'n2-reading.json'
    && article?.verificationStatus === 'ocr-needs-review'
    && (!text(article?.paperId) || !text(article?.readingKind) || !Array.isArray(article?.readingQuestions) || article.readingQuestions.length === 0);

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
  const n3 = fileLabel === 'n3-reading.json';
  const ungraded = n3 && article?.exam === '2020-12';
  if (n3) {
    const i = article?.passageIndex;
    const date = article?.exam;
    if (!n3Sessions.includes(date) || article.id !== 'jlpt-n3-' + date + '-reading-0' + i ||
        article.verificationStatus !== n3Status(date) || !Number.isInteger(i) || i < 1 || i > 8 ||
        article.readingKind !== n3Kind(i) || article.readingQuestions?.length !== [1,1,1,1,3,3,4,2][i-1] ||
        !text(article.title) || !Array.isArray(article.origins) || article.origins.length !== safeParagraphs.length)
      issue(report, 'errors', 'N3_IDENTITY', scope, 'N3 分篇、题量或判分来源与清单不符');
    const tableIds = new Set(Array.isArray(article.tables) ? article.tables.map(t => t.p) : []);
    if (safeParagraphs.some((p, i) => typeof p !== 'string' || p.includes('\t') !== tableIds.has(i)
        || p.split('\n').some(line => !text(line))))
      issue(report, 'errors', 'N3_LAYOUT', scope, 'N3 缺少表格标记或正文行');
  }
  const questionNumbers = new Set();
  for (const question of Array.isArray(article?.readingQuestions) ? article.readingQuestions : []) {
    const questionScope = `${scope}#${question?.number ?? '<missing-number>'}`;
    if (!Number.isInteger(question?.number) || question.number < 1) issue(report, 'errors', 'QUESTION_NUMBER_INVALID', questionScope, '题号必须是整数');
    if (questionNumbers.has(question?.number)) issue(report, 'errors', 'QUESTION_NUMBER_DUPLICATE', questionScope, '同一文章内题号重复');
    questionNumbers.add(question?.number);
    const key = ungraded ? id + "#" + questionNumbers.size : `${article?.paperId}#${question?.number}`;
    if (seenQuestionKeys.has(key)) issue(report, 'errors', 'QUESTION_KEY_DUPLICATE', questionScope, '同一场次跨篇题号重复');
    seenQuestionKeys.add(key);
    if (!text(question?.stem)) issue(report, 'errors', 'QUESTION_STEM_MISSING', questionScope, '题干为空');
    if (!Array.isArray(question?.options) || question.options.length !== 4 || question.options.some((option) => !text(option))) {
      issue(report, 'errors', 'QUESTION_OPTIONS_INVALID', questionScope, '每道阅读题须有四个非空选项');
    }
    if (ungraded ? question?.answer !== null : !Number.isInteger(question?.answer) || question.answer < 1 || question.answer > (question.options?.length ?? 0)) {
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

  const allowedStatuses = new Set(['verified', 'machine-reviewed', 'ocr-needs-review', ...(n3 ? ['web-supplemented-practice','ungraded'] : [])]);
  if (!allowedStatuses.has(article?.verificationStatus)) {
    issue(report, 'warnings', 'ARTICLE_STATUS_UNKNOWN', scope, '文章校验状态不在约定集合中', { status: article?.verificationStatus ?? null });
    report.pending.statusUnknown.push(id);
  }
  if (article?.verificationStatus === 'ocr-needs-review') report.pending.ocrNeedsReview.push(id);
  for (const key of ['annotations','underlines','tables']) {
    if (article?.[key] != null && !Array.isArray(article[key]))
      issue(report,'errors','LAYOUT_INVALID',scope,'版面数据须为数组', {key});
  }
  const rows = key => Array.isArray(article?.[key]) ? article[key] : [];
  for (const range of rows('underlines')) validateRange(range, safeParagraphs, report, scope);
  for (const p of rows('annotations')) {
    if (!Number.isInteger(p) || p < 0 || p >= safeParagraphs.length)
      issue(report,'errors','FOOTNOTE_INVALID',scope,'原卷注释段落越界', {p});
  }
  for (const table of rows('tables')) {
    const lines = String(safeParagraphs[table?.p] ?? '').split('\n');
    if (!Number.isInteger(table?.p) || table.p < 0 || table.p >= safeParagraphs.length ||
        lines.length !== table.rows || lines.some(line => line.split('\t').length !== table.columns))
      issue(report,'errors','TABLE_INVALID',scope,'表格段落或行列尺寸与原文不符');
  }
}

function collectQualityPending(quality, report) {
  for (const [paperId, paper] of Object.entries(quality?.papers ?? {})) {
    const issues = Array.isArray(paper?.issues) ? paper.issues : [];
    const conflicts = Array.isArray(paper?.conflicts) ? paper.conflicts : [];
    const corrections = Array.isArray(paper?.corrections) ? paper.corrections : [];
    const referenceDifferences = paper.referenceDifferences ?? [];
    if (issues.length || conflicts.length || referenceDifferences.length) {
      report.pending.qualityFlags.push({ paperId, issues, conflicts, referenceDifferences });
    }
    if (corrections.length) report.pending.qualityCorrections.push({ paperId, count: corrections.length });
  }
}

export function validateJlptData({ root = APP_ROOT, readInput = readJson } = {}) {
  const dataDir = path.join(root, 'data');
  const report = {
    schemaVersion: 2,
    generatedBy: 'scripts/validate-jlpt-v13.mjs',
    ok: false,
    errors: [],
    warnings: [],
    pending: {
      ocrNeedsReview: [],
      sourceFlags: [],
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
  let legacyN2, n3;
  let quality;
  let source;
  try {
    exams = readInput(path.join(dataDir, 'jlpt-exams.json'));
    reading = readInput(path.join(dataDir, 'jlpt-reading.json'));
    n3 = readInput(path.join(dataDir, 'n3-reading.json'));
    legacyN2 = readInput(path.join(dataDir, 'n2-reading.json'));
    quality = readInput(path.join(dataDir, 'jlpt-quality.json'));
    source = readInput(path.join(dataDir, 'jlpt-source-audit.json'));
  } catch (error) {
    issue(report, 'errors', 'DATA_LOAD_FAILED', 'data', error.message);
    report.ok = false;
    return report;
  }

  const n3Rows = Array.isArray(n3.articles) ? n3.articles : [];
  const n3Exams = n3Sessions.map(date => ({id:'N3-' + date, level:'N3',year:+date.slice(0,4),month:+date.slice(-2)}));
  const examRows = [...(Array.isArray(exams.exams) ? exams.exams : []), ...n3Exams];
  if (n3.count !== n3Rows.length || n3Rows.length !== 248)
    issue(report, 'errors', 'N3_COUNT_MISMATCH','n3-reading.json','N3 分篇数量异常');
  const readingRows = Array.isArray(reading.articles) ? reading.articles : [];
  const legacyRows = Array.isArray(legacyN2.articles) ? legacyN2.articles : [];
  if (exams.count !== examRows.length - n3Exams.length) issue(report, 'errors', 'EXAM_COUNT_MISMATCH', 'jlpt-exams.json', 'count 与 exams.length 不一致');
  if (reading.count !== readingRows.length) issue(report, 'errors', 'READING_COUNT_MISMATCH', 'jlpt-reading.json', 'count 与 articles.length 不一致');
  if (legacyN2.count !== legacyRows.length) issue(report, 'errors', 'N2_COUNT_MISMATCH', 'n2-reading.json', 'count 与 articles.length 不一致');

  const examIds = new Set();
  for (const exam of examRows) {
    const scope = `exam:${exam?.id ?? '<missing-id>'}`;
    if (!text(exam?.id)) issue(report, 'errors', 'EXAM_ID_MISSING', scope, '试卷缺少 id');
    if (examIds.has(exam?.id)) issue(report, 'errors', 'EXAM_ID_DUPLICATE', scope, '试卷 id 重复');
    examIds.add(exam?.id);
    if (!['N1', 'N2','N3'].includes(exam?.level)) issue(report, 'errors', 'EXAM_LEVEL_INVALID', scope, '试卷等级必须是 N1、N2 或 N3');
    if (!Number.isInteger(exam?.year) || ![2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026].includes(exam.year)) {
      issue(report, 'errors', 'EXAM_YEAR_INVALID', scope, '试卷年份不在支持范围');
    }
    if (exam?.level === 'N3' ? !/^[a-f0-9]{64}$/.test(n3.source?.[exam.id.slice(3)]) : !text(exam?.path) || !text(exam?.markdown)) issue(report, 'errors', 'EXAM_SOURCE_MISSING', scope, '试卷缺少原始路径或 Markdown');
  }

  const seenArticleIds = new Set();
  const seenQuestionKeys = new Set();
  for (const article of readingRows) validateArticle(article, 'jlpt-reading.json', report, seenArticleIds, seenQuestionKeys);
  for (const article of legacyRows) validateArticle(article, 'n2-reading.json', report, seenArticleIds, seenQuestionKeys);
  for (const article of n3Rows) validateArticle(article, 'n3-reading.json', report, seenArticleIds, seenQuestionKeys);
  if (new Set(legacyRows.map((article) => article.paperId).filter(Boolean)).size > 0) {
    const legacyPaperIds = new Set(legacyRows.map((article) => article.paperId).filter(Boolean));
    const newPaperIds = new Set(readingRows.map((article) => article.paperId).filter(Boolean));
    for (const paperId of legacyPaperIds) {
      if (newPaperIds.has(paperId)) issue(report, 'errors', 'N2_PAPER_OVERLAP', `paper:${paperId}`, '两个 N2 数据文件重复覆盖同一试卷');
    }
  }

  const units = readingUnits(legacyRows,readingRows,n3Rows);
  const byExam = Object.groupBy(units, examKey);
  for (const a of units) {
    if (!examIds.has(examKey(a)) || a.paperId !== a.id.slice(0,-3) ||
        articleSession(a)?.slice(0,4) !== String(a.year))
      issue(report,'errors','ARTICLE_EXAM_MISMATCH',a.id,'分篇与试卷编号或年份不一致');
  }
  for (const exam of examRows) {
    const group = byExam[exam.id] ?? [];
    const check = exam.level === 'N3' ? {units:8,questions:16} : quality.papers?.[exam.id];
    if (exam.id === 'N3-2020-12' && group.flatMap(a => a.readingQuestions.map(q=>q.number)).join(',') !==
        '24,25,25,27,27,28,29,30,31,32,33,34,35,36,37,38')
      issue(report,'errors','N3_PRINT_ORDER',exam.id,'重号试卷的题序有变化');
    if (exam.id !== [exam.level,exam.year,String(exam.month).padStart(2,'0')].join('-') ||
        !group.length || group.length !== check?.units || countQuestions(group) !== check?.questions)
      issue(report,'errors','PAPER_COVERAGE',exam.id,'试卷编号、分篇数或题数与质量报告不一致');
  }
  const archived = report.pending.incompleteLegacy.filter(id => units.some(a=>a.paperId===id));
  for (const id of report.pending.incompleteLegacy)
    if (!archived.includes(id)) issue(report,'errors','UNCOVERED_PLACEHOLDER',id,'旧卷没有可训练分篇');
  for (const article of readingRows) {
    const review = source.units?.[article.id];
    if (!review) issue(report,'errors','SOURCE_AUDIT_MISSING',article.id,'未找到分篇来源检查记录');
    if (review?.review?.startsWith('WARN'))
      report.pending.sourceFlags.push({articleId:article.id, page:review.page, message:review.review.slice(5)});
  }
  const runtimeLevels = Object.fromEntries(['N1','N2','N3'].map(level=>{
    const rows = units.filter(a=>articleLevel(a)===level);
    return [level,{articles:rows.length,questions:countQuestions(rows)}];
  }));
  collectQualityPending(quality, report);
  const levels = countBy(examRows, (exam) => exam.level);
  const readingLevels = countBy(readingRows, (article) => articleLevel(article) ?? 'unknown');
  const readingKinds = countBy(readingRows, (article) => article.readingKind ?? 'unknown');
  report.summary = {
    exams: { total: examRows.length, byLevel: levels },
    runtimeReading: { totalArticles: units.length, totalQuestions: countQuestions(units), byLevel: runtimeLevels,
      kinds: countBy(units, a => a.readingKind), withFootnotes: units.filter(a=>a.annotations?.length).length,
      withUnderlines: units.filter(a=>a.underlines?.length).length, withTables: units.filter(a=>a.tables?.length).length },
    n3Grading: countBy(n3Rows.flatMap(a => Array.isArray(a.readingQuestions) ? a.readingQuestions.map(() => a.verificationStatus) : []), x=>x),
    archivedPlaceholders: archived.length,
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
  const r = s.runtimeReading;
  const key = pending.qualityFlags.flatMap(x=>x.referenceDifferences.map(q=>x.paperId+' 第 '+q.number+' 题'));
  return `# 知読 V1.3 阅读数据与复核清单

本清单由 local-app/scripts/validate-jlpt-v13.mjs 生成。在 local-app 中运行 npm run jlpt:validate 可重复检查六份本地文件，不改原文与答案。

结构校验${report.ok ? '通过' : '未通过'}，${report.errors.length} 个错误，${report.warnings.length} 个警告。结构可读不代表内容已人工校对。

| 学习入口 | 场次 | 分篇 | 阅读题 |
| --- | ---: | ---: | ---: |
${['N1','N2','N3'].map(l=>'| '+l+' | '+s.exams.byLevel[l]+' | '+r.byLevel[l].articles+' | '+r.byLevel[l].questions+' |').join('\n')}
| 合计 | ${s.exams.total} | ${r.totalArticles} | ${r.totalQuestions} |

实际阅读合并了新版 ${s.structuredReading.totalArticles} 篇、早期 N2 的 ${s.legacyN2.verified} 篇及 N3 的 ${r.byLevel.N3.articles} 篇。另有 ${s.archivedPlaceholders} 条旧 OCR 整卷记录已由分篇覆盖，不重复计入。原卷注释段落见于 ${r.withFootnotes} 篇，下划线见于 ${r.withUnderlines} 篇，表格见于 ${r.withTables} 篇。这些字段描述原卷排版，无法衡量词汇或语法标注覆盖率。

## N3 判分边界

机审答案 ${s.n3Grading['machine-reviewed']} 题。2012-07、2016-12、2019-07、2021-07、2026-07 共 ${s.n3Grading['web-supplemented-practice']} 题使用补证参考答案，仅供练习。2020-12 共 ${s.n3Grading.ungraded} 题，保留印刷重号且不判分。2010-12 缺少原题，2020-07 无场次。

## 阻塞错误

${list(report.errors,x=>[x.code,x.scope,x.message].join(' '))}

## 先对照原卷和可靠答案

### 保留答案与答案表不一致

${list(key)}

### 分篇来源复查仍有差异

${list(pending.sourceFlags,x=>x.articleId+'，第 '+x.page+' 页，'+x.message)}

### 质量报告标记

提取冲突指不同数据来源有分歧。已保留原选择，未经复核不改答案。以下项目与前两组可能重叠。

${list(pending.qualityFlags,x=>x.paperId+' · 问题 '+x.issues.length+' 条，提取冲突 '+x.conflicts.length+' 条，保留答案差异 '+x.referenceDifferences.length+' 条')}

### 来源或状态缺失

${list([...pending.sourceMissing,...pending.sourceIncomplete,...pending.statusUnknown])}

## 建议抽查自动修正

${list(pending.qualityCorrections,x=>x.paperId+' · '+x.count+' 条')}

## 已归档的整卷占位

${list(pending.incompleteLegacy)}
`;
}
function writeReport(file, content) {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') === content) return;
  fs.writeFileSync(file, content, 'utf8');
}

function main() {
  const report = validateJlptData();
  const outputDir = path.join(APP_ROOT, 'data');
  const docsDir = path.resolve(APP_ROOT, '..', 'docs');
  if (!report.summary.exams) { console.error(report.errors); process.exitCode = 1; return; }
  const reviewMarkdown = renderReviewMarkdown(report).replace(/\n+$/, '');
  writeReport(path.join(outputDir, 'jlpt-v13-validation.json'), `${JSON.stringify(report, null, 2)}\n`);
  fs.mkdirSync(docsDir, { recursive: true });
  writeReport(path.join(docsDir, 'JLPT-V1.3数据校验与待复核清单.md'), `${reviewMarkdown}\n`);
  console.log(JSON.stringify({
    ok: report.ok,
    errors: report.errors.length,
    warnings: report.warnings.length,
    exams: report.summary.exams,
    reading: report.summary.runtimeReading,
    legacyN2: report.summary.legacyN2,
    pending: {
      ocrNeedsReview: report.pending.ocrNeedsReview.length,
      qualityFlags: report.pending.qualityFlags.length,
      sourceFlags: report.pending.sourceFlags.length
    }
  }, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
