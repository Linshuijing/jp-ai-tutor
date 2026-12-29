import { sourceRestorer } from "./restore.mjs";
﻿// Boundaries of the reading sections in the supplied answer booklets.
export function range(id) {
  const date = id.slice(3);
  if (id.startsWith("N2-"))
    return [
      date < "2018-12" ? 55 : date < "2020" ? 53 : 52,
      date < "2018-12"
        ? 75
        : date < "2019-12"
          ? 73
          : date < "2021-12"
            ? 72
            : 71,
    ];
  if (!id.startsWith("N1-")) throw Error("未知等级");
  return [
    date < "2020" ? 46 : 45,
    date < "2011"
      ? 71
      : date < "2019"
        ? 70
        : date < "2020" || date.startsWith("2021")
          ? 69
          : date < "2022-12"
            ? 68
            : 66,
  ];
}

export function answerSheet(id, raw) {
  const [first, last] = range(id);
  const s = raw.normalize("NFKC");
  const start = s.search(new RegExp(first + "[番)]"));
  const rows = s
    .slice(start)
    .split(/听解|聴解|聪解/)[0]
    .split("\n");
  const digits = rows
    .filter((t) => /^[1-4 ]{3,}$/.test(t.trim()))
    .join("")
    .replace(/\s/g, "");
  if (
    start < 0 ||
    digits.length !== last - first + 1 ||
    !rows.some((t) => new RegExp(last + "[番)]").test(t))
  )
    throw Error(id + " 答案表不完整");
  return digits;
}

export function auditData(text) {
  const answers = text.match(/^K\s*(\d+)\s*[|｜]\s*([0-4 ]+)/m);
  const evidence = new Map();
  for (const [, n, a, quote] of text.matchAll(
    /^E\s*(\d+)\s*[|｜]\s*([0-4])\s*[|｜](.+)$/gm,
  )) {
    evidence.set(+n, {
      answer: +a,
      quote: quote.trim().replace(/[《》]/g, ""),
    });
  }
  return {
    first: Number(answers?.[1]),
    digits: answers?.[2].replaceAll(" ", ""),
    evidence,
    issues: text.match(/^!.+/gm) || [],
  };
}

export function parseDraft(s) {
  return s
    .replace(/《《/g, "《")
    .replace(/》》/g, "》")
    .replace(/\r/g, "")
    .split(/^#+\s*/m)
    .slice(1)
    .map((raw) => {
      const [label, ...lines] = raw
        .trim()
        .split("\n")
        .map((t) => t.trim())
        .filter((t) => t && !/^(\x60{3}|---)/.test(t));
      const body = [],
        questions = [];
      for (const line of lines) {
        if (!/^Q\s*\d+/.test(line)) {
          body.push(
            line.includes("|") && !line.startsWith("|") ? "|" + line : line,
          );
          continue;
        }
        const [n, stem, ...args] = line
          .replace(/[《》]/g, "")
          .replaceAll("｜", "|")
          .split("|")
          .map((t) => t.trim());
        const answer = Number(args.pop());
        const options = args.map((t, i) =>
          t.replace(new RegExp("^" + (i + 1) + "[.．、](?![0-9])\\s*"), ""),
        );
        const quotes = Array.from(
          line.split(/[|｜]/)[1]?.matchAll(/《([^《》]+)》/g) || [],
          (m) => m[1],
        );
        questions.push({
          number: Number(n.slice(1)),
          stem,
          options,
          answer,
          quotes,
        });
      }
      return {
        title: label.replace(
          /^(?:短篇|中篇|长篇|综合理解|主张理解|主張理解|情報検索|信息検索|信息检索|短文|中文|長文)[：:\s]*/,
          "",
        ),
        body,
        questions,
      };
    });
}

function bodyData(lines) {
  const paragraphs = [],
    underlines = [],
    tables = [],
    annotations = [];
  for (let i = 0; i < lines.length; ) {
    let t = lines[i++];
    const p = paragraphs.length;
    if (t.startsWith("|")) {
      const rows = [t];
      while (lines[i]?.startsWith("|")) rows.push(lines[i++]);
      const cells = rows
        .filter((r) => !/^[-|: ]+$/.test(r))
        .map((r) =>
          r
            .slice(1)
            .replace(/\|$/, "")
            .split("|")
            .map((x) => x.trim()),
        );
      const columns = Math.max(...cells.map((r) => r.length));
      if (!cells.length) continue;
      if (columns >= 2) tables.push({ p, columns, rows: cells.length });
      t = cells
        .map((r) => r.concat(Array(columns - r.length).fill("")).join("\t"))
        .join("\n");
    }
    let removed = 0;
    t = t.replace(/《([^《》\n\t]+)》/g, (_, q, index) => {
      const start = index - removed;
      removed += 2;
      underlines.push({ p, start, end: start + q.length });
      return q;
    });
    if (/[《》�]/.test(t) || !t.trim())
      throw Error("正文标记异常 " + t.slice(0, 30));
    if (/^[（(【※]?注[０-９0-9）):：\s】]/.test(t)) annotations.push(p);
    paragraphs.push(t);
  }
  return { paragraphs, underlines, tables, annotations };
}

export function convert(exam, scan, draft, review = "") {
  const { id, level, year, path } = exam;
  const date = id.slice(3),
    paperId = "jlpt-" + id.toLowerCase() + "-reading";
  const [first, last] = range(id);
  const key = answerSheet(id, scan.key);
  const audit = auditData(review);
  const all = parseDraft(draft);
  const firstShort = all.findIndex((u) =>
    u.questions.some((q) => q.number === first),
  );
  const shorts = all.slice(firstShort, firstShort + (level === "N2" ? 5 : 4));
  const initial = shorts.flatMap((u) => u.questions);
  if (
    initial.length === shorts.length &&
    initial.every((q, i) => q.number === first + i)
  )
    shorts.forEach((u, i) => (u.questions = [initial[i]]));
  const units = all.filter((u) =>
    u.questions.some((q) => q.number >= first && q.number <= last),
  );
  const numbers = units.flatMap((u) => u.questions.map((q) => q.number));
  if (numbers.length !== key.length || numbers.some((n, i) => n !== first + i))
    throw Error("题号缺失或错序 " + numbers.join(","));
  const short = level === "N2" ? 5 : 4,
    tail = level === "N2" ? 3 : 4;
  if (units.length < short + tail + 3 || units.length > short + tail + 4)
    throw Error("篇数异常 " + units.length);
  const conflicts = [],
    corrections = [];
  const original = Object.values(scan.pages)
    .join("")
    .normalize("NFKC")
    .replace(/\s/g, "");
  const {restore, dedupe} = sourceRestorer(scan, exam.markdown, corrections);
  const articles = units.map(({ title, body, questions }, i) => {
    const readingKind =
      i < short
        ? "短篇"
        : i < units.length - tail
          ? "中篇"
          : ["长篇", "综合理解", "主张理解", "信息检索"][i - units.length + 4];
    const number = questions[0].number;
    for (const q of questions) {
      q.stem = dedupe(q.stem, q.number);
      q.options = q.options.map(option => dedupe(option, q.number));
    }
    const data = bodyData(
      body.filter((t) => !/^問題\d+.*選びなさい。$/.test(t))
        .map(t => restore(dedupe(t, number), number)),
    );
    const text = data.paragraphs.join("\n\n");
    if (
      !title ||
      text.length < 100 ||
      questions.length < (i < short ? 1 : 2) ||
      questions.length > (i < short ? 1 : 4)
    )
      throw Error("篇目结构异常 " + questions[0].number);
    // Recover literal question references that were missing from the scan.
    for (const q of questions) {
      const phrases = [
        ...q.quotes,
        ...Array.from(q.stem.matchAll(/「([^「」]{3,80})」/g), (m) => m[1]),
      ];
      const prefix = q.stem.match(
        /^[①-⑨]?(.{3,50}?)(?:とは[、ど]|とあるが|というのは|とあるのは)/,
      )?.[1];
      if (prefix) phrases.push(prefix);
      for (const phrase of phrases) {
        if (
          text.indexOf(phrase) < 0 ||
          text.indexOf(phrase) !== text.lastIndexOf(phrase)
        )
          continue;
        const p = data.paragraphs.findIndex((t) => t.includes(phrase));
        if (p < 0 || data.tables.some((t) => t.p === p)) continue;
        const start = data.paragraphs[p].indexOf(phrase),
          end = start + phrase.length;
        if (
          !data.underlines.some(
            (u) => u.p === p && u.start < end && u.end > start,
          )
        )
          data.underlines.push({ p, start, end });
      }
    }
    data.underlines.sort((a, b) => a.p - b.p || a.start - b.start);
    const readingQuestions = questions.map((q) => {
      const { number: n } = q;
      let { options } = q;
      let { stem } = q;
      if (options.length === 3) {
        const raw = Object.values(scan.pages).join("\n").split("\n");
        const j = raw.findIndex(
          (t) => t.startsWith(String(n)) && stem.startsWith(t.slice(2).trim()),
        );
        const rows = raw.slice(j + 1, j + 5);
        if (
          j >= 0 &&
          rows.length === 4 &&
          rows.every((t, i) => t.startsWith(String(i + 1))) &&
          rows.slice(1).every((t, i) => t.slice(1).trim() === options[i])
        ) {
          const after = raw[j].slice(2).trim();
          corrections.push({
            number: n,
            before: stem,
            after,
            reason: "scan: separate first option",
          });
          stem = after;
          options = [rows[0].slice(1).trim(), ...options];
        }
      }
      if (
        !stem ||
        options.length !== 4 ||
        options.some((x) => !x) ||
        new Set(options).size !== 4
      )
        throw Error("题干或选项异常 " + n);
      // Only undo repeated OCR fragments if the scan supports the whole replacement.
      const candidate = stem.replace(/([ぁ-ん]{2,5})\1/g, "$1");
      if (
        candidate !== stem &&
        original.includes(candidate.normalize("NFKC").replace(/\s/g, ""))
      ) {
        corrections.push({
          number: n,
          before: stem,
          after: candidate,
          reason: "scan",
        });
        stem = candidate;
      }
      const answer = Number(key[n - first]);
      const hint = audit.evidence.get(n);
      if (
        q.answer !== answer ||
        (review &&
          (Number(audit.digits?.[n - audit.first]) !== answer ||
            (hint && hint.answer !== answer)))
      )
        conflicts.push({
          number: n,
          sheet: answer,
          extract: q.answer,
          audit: hint?.answer,
          key: audit.digits?.[n - audit.first],
        });
      const evidence =
        hint?.answer === answer &&
        hint.quote.length >= 4 &&
        text.includes(hint.quote)
          ? hint.quote
          : undefined;
      return { number: n, stem, options, answer, evidence };
    });
    return {
      id: paperId + "-" + String(i + 1).padStart(2, "0"),
      paperId,
      exam: date,
      year,
      section: "reading",
      passageIndex: i + 1,
      readingKind,
      title: level + " " + date + " · " + readingKind + " · " + title,
      ...data,
      readingQuestions,
      verificationStatus: "machine-reviewed",
      underlineSource: "stem-quote",
      sources: [
        {
          url: "",
          locator:
            path + " · " + questions[0].number + "–" + questions.at(-1).number,
          access: "local OCR",
          license: "user-provided",
        },
      ],
      notes: ["原卷自动转录，标线根据题干重建。参考答案取自配套答案表。"],
    };
  });
  return {
    articles,
    corrections,
    conflicts,
    issues: audit.issues,
    answers: key,
    audited: audit.digits?.length || 0,
  };
}
