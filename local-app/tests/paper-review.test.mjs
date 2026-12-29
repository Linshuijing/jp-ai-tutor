import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  grade,
  diagnosis,
  evidence,
  questionId,
} from "../src/jlpt/paper-review.mjs";
import { latest } from "../src/jlpt/review.mjs";
import { answerSheet, range, convert } from "../scripts/reading/paper.mjs";
import { explainText, questionLayout } from "../shared/explain-text.mjs";

const load = (name) => JSON.parse(readFileSync("data/" + name + ".json"));
const original = load("n2-reading").articles.filter((a) => a.readingKind);
const article = original[5];
const [q] = article.readingQuestions;
test("限时交卷：未答计错，FSRS 到期与重练后错题更新，历史不丢失", () => {
  const t = Date.UTC(2026, 0, 1);
  const { next, score, total } = grade(
    article,
    { [q.number]: q.answer },
    {},
    t,
  );
  assert.equal(score, 1);
  assert.equal(total, 3);
  const { wrong, stats } = diagnosis([article], next, t);
  assert.equal(wrong.length, 2);
  assert.equal(wrong[0].last.choice, "未作答");
  assert.equal(stats[0].correct, 1);
  assert.equal(diagnosis([article], next, t + 86400000).due.length, 3);
  const answers = Object.fromEntries(
    article.readingQuestions.map((q) => [q.number, q.answer]),
  );
  const second = grade(
    article,
    answers,
    JSON.parse(JSON.stringify(next)),
    t + 86400000,
  );
  assert.equal(diagnosis([article], second.next, t + 86400000).wrong.length, 0);
  assert.equal(second.next[questionId(article, q)].attempts.length, 2);
  assert.equal(latest(next[questionId(article, q)]).at, t);
  assert.throws(() => grade(article, { [q.number]: 5 }, {}, t));
});
test("定位只返回可逐字还原的原句，支持 UTF-16 和表格", () => {
  const a = { paragraphs: ["𠮷野", "期間\t利用料金\n夏季\t500円"] };
  const hit = evidence(a, { ...q, evidence: "利用料金" });
  assert.equal(a.paragraphs.join("\n\n").slice(hit.start, hit.end), "利用料金");
  assert.equal(hit.start, 8);
  assert.equal(evidence(article, q).source, "相关原句");
});
test("缺少答案、题号错位和缺失选项均拒绝导入", () => {
  const id = "N2-2026-07";
  assert.throws(() => answerSheet(id, "(52) (71)\n1 2"));
  const scan = { pages: {"1":"本文"}, key: "(52) (71)\n" + "1 ".repeat(20) };
  assert.throws(
    () => convert({ id }, scan, "#短篇 title\n本文\nQ52|題|a|b|c|d|1"),
    /题号/,
  );
  const counts = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 2];
  let n = 52;
  const draft = counts
    .map(
      (k) =>
        "#短篇 例\n" +
        "本文".repeat(60) +
        "\n" +
        Array.from({ length: k }, () => "Q" + n++ + "|題|a|b|c|d|1").join("\n"),
    )
    .join("\n");
  assert.throws(
    () => convert({ id }, scan, draft.replace("|c|", "||")),
    /选项/,
  );
});
test("64 套考试按等级、场次隔离，逐题逐篇检查答案、注释、表格和划句坐标", () => {
  const all = [...original, ...load("jlpt-reading").articles];
  const report = load("jlpt-quality");
  assert.deepEqual(report.retry, []);
  assert.equal(report.benchmark.questions, 126);
  assert.equal(new Set(all.map((a) => a.id)).size, all.length);
  const groups = Object.groupBy(all, (a) => a.id.slice(5, 15).toUpperCase());
  assert.equal(Object.keys(groups).length, 64);
  for (const { id } of load("jlpt-exams").exams) {
    const [first, last] = range(id);
    const units = groups[id];
    const metrics = report.papers[id];
    assert.equal(metrics.audited, last - first + 1, id);
    assert.equal(units.length, metrics.units, id);
    const questions = units.flatMap((a) => a.readingQuestions);
    assert.deepEqual(
      questions.map((q) => q.number),
      Array.from({ length: last - first + 1 }, (_, i) => first + i),
    );
    for (const [i, a] of units.entries()) {
      assert.equal(a.passageIndex, i + 1);
      const body = a.paragraphs.join("\n\n"),
        full = explainText(a);
      assert.equal(full.slice(0, body.length), body);
      assert.doesNotMatch(body, /^Q\d+\||�|<｜DSML/m);
      for (const { p, start, end } of a.underlines)
        assert.ok(start >= 0 && start < end && end <= a.paragraphs[p].length);
      for (const p of a.annotations) assert.ok(a.paragraphs[p]);
      for (const { p, columns, rows } of a.tables) {
        assert.equal(a.paragraphs[p].split("\n").length, rows);
        assert.ok(
          a.paragraphs[p]
            .split("\n")
            .every((row) => row.split("\t").length === columns),
        );
      }
      for (const [j, q] of a.readingQuestions.entries()) {
        assert.equal(new Set(q.options).size, 4);
        const pos = questionLayout(a).questions[j];
        assert.equal(
          full.slice(pos.stemBase, pos.stemBase + q.stem.length),
          q.stem,
        );
        for (const o of pos.options)
          assert.equal(
            full.slice(o.textBase, o.textBase + o.text.length),
            o.text,
          );
        if (a.verificationStatus !== "verified")
          assert.equal(q.answer, +metrics.answers[q.number - first]);
        const hit = evidence(a, q);
        if (hit) assert.equal(body.slice(hit.start, hit.end), hit.text);
      }
    }
  }
});

import { sourceRestorer } from "../scripts/reading/restore.mjs";

test("补回注释时只接受唯一的前后文，重复假名须有两份 OCR 同时支持", () => {
  const changes = [];
  const text = "この本では（注２）東京の街を歩く話を紹介しています。";
  const line = "この本では《東京の街を歩く話》を紹介しています。";
  const {restore,dedupe} = sourceRestorer({pages:{8:text}},text,changes);
  assert.equal(restore(line, 55), "この本では（注2）《東京の街を歩く話》を紹介しています。");
  assert.equal(restore(text, 55), text);
  assert.equal(changes[0].page,8);
  const ambiguous = sourceRestorer({pages:{7:text,8:text}},text,[]);
  assert.equal(ambiguous.restore(line,55),line);
  const repeated = "東京の街を歩く話をを紹介しています。";
  assert.equal(dedupe(repeated,55), repeated.replace("をを","を"));
  assert.equal(sourceRestorer({pages:{8:text}},"",[]).dedupe(repeated,55), repeated);
});

test("分项误差和六套基准的总字符数一致", () => {
  const {fieldErrors,benchmark} = load("jlpt-quality");
  for (const field of ["chars", "scan", "model", "markdown"]) {
    assert.equal(Object.values(fieldErrors).reduce((sum,f)=>sum+f[field],0),benchmark[field]);
  }
  assert.equal(fieldErrors.option.fields, 504);
  assert.equal(fieldErrors.stem.fields, 126);
  assert.equal(fieldErrors.information.fields, 6);
});
