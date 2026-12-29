import { splitPaper } from "../scripts/n2-passages.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  explainText,
  questionLayout,
  questionsOf,
} from "../shared/explain-text.mjs";
const read = (name) =>
  JSON.parse(
    readFileSync(new URL("../data/" + name + ".json", import.meta.url), "utf8"),
  );
const { articles } = read("n2-reading");
const manual = read("n2-reading-manual").questions;
const keys = {
  "2012-12": "231444132141322121343",
  "2012-07": "243231122144433411323",
  "2011-12": "114142244123314342233",
  "2011-07": "322123443143211314441",
  "2010-12": "233441224321331324142",
  "2010-07": "234213312341331132424",
};
const counts = {
  "2010-07": ["00001343760", "01200222011"],
  "2010-12": ["10120351250", "10000221000"],
  "2011-07": ["11223555150", "01010122010"],
  "2011-12": ["31223255040", "00000202000"],
  "2012-07": ["01323223441", "00000200010"],
  "2012-12": ["20011623050", "10010022020"],
};
for (const year of [2010, 2011, 2012])
  for (const month of ["07", "12"]) {
    const exam = year + "-" + month;
    test(exam + " N2 Article 与原卷校对记录一致", () => {
      const id = "jlpt-n2-" + exam + "-reading";
      const rows = articles.filter((a) => a.exam === exam);
      assert.equal(rows.length, 11);
      const source = readFileSync(
        new URL("../data/n2-passages/" + exam + ".txt", import.meta.url),
        "utf8",
      );
      const rebuilt = splitPaper(
        {
          id,
          exam,
          year,
          readingQuestions: manual[id],
          sources: rows[0].sources,
        },
        source,
      );
      const all = rows.flatMap(questionsOf);
      assert.deepEqual(all, manual[id]);
      assert.equal(all.map((q) => q.answer).join(""), keys[exam]);
      assert.deepEqual(
        rows.map((a) => a.readingKind),
        [
          "短篇",
          "短篇",
          "短篇",
          "短篇",
          "短篇",
          "中篇",
          "中篇",
          "中篇",
          "综合理解",
          "长篇",
          "信息检索",
        ],
      );
      assert.deepEqual(
        rows.map((a) => a.tables.length),
        [
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          exam === "2011-07" ? 2 : exam === "2011-12" ? 0 : 1,
        ],
      );
      for (const [index, a] of rows.entries()) {
        assert.equal(a.id, id + "-" + String(index + 1).padStart(2, "0"));
        assert.equal(a.passageIndex, index + 1);
        assert.equal(a.year, year);
        assert.equal(a.verificationStatus, "verified");
        assert.deepEqual(a.paragraphs, rebuilt[index].paragraphs);
        const body = a.paragraphs.join("\n\n");
        assert.ok(
          body.length >=
            [140, 160, 170, 150, 180, 500, 500, 480, 400, 850, 580][index],
        );
        assert.doesNotMatch(
          body,
          /試験が始まる|問題用紙|聴解|[《》�]|次の文章を読んで/,
        );
        assert.equal(a.annotations.length, Number(counts[exam][0][index]));
        assert.equal(a.underlines.length, Number(counts[exam][1][index]));
        for (const p of a.annotations)
          assert.match(a.paragraphs[p], /^（注[０-９]*）.+：/);
        for (const { p, start, end } of a.underlines) {
          const quote = a.paragraphs[p].slice(start, end);
          assert.ok(quote.trim() && source.includes("《" + quote + "》"));
        }
        for (const table of a.tables) {
          const lines = a.paragraphs[table.p].split("\n");
          assert.equal(lines.length, table.rows);
          assert.ok(
            lines.every((line) => line.split("\t").length === table.columns),
          );
        }
        if (index === 8)
          for (const marker of ["Ａ", "Ｂ"])
            assert.ok(a.paragraphs.includes(marker));
        assert.equal(a.exam, exam);
        assert.equal(a.section, "reading");
        assert.ok(a.paragraphs.length && a.paragraphs.every((p) => p.trim()));
        assert.ok(
          a.conversion.answerSource.startsWith(year + "年" + month + "月"),
        );
        const qs = questionsOf(a);
        const first = [55, 56, 57, 58, 59, 60, 63, 66, 69, 71, 74][index];
        assert.equal(qs.length, [1, 1, 1, 1, 1, 3, 3, 3, 2, 3, 2][index]);
        assert.equal(a.conversion.questionCount, qs.length);
        assert.deepEqual(
          a.conversion.answerKey,
          Object.fromEntries(qs.map((q) => [q.number, String(q.answer)])),
        );
        const text = explainText(a);
        const layout = questionLayout(a);
        assert.equal(layout.start, a.paragraphs.join("\n\n").length + 2);
        assert.equal(layout.questions.length, qs.length);
        qs.forEach((q, i) => {
          assert.equal(q.number, first + i);
          assert.equal(q.options.length, 4);
          assert.equal(new Set(q.options).size, 4);
          assert.ok([1, 2, 3, 4].includes(q.answer));
          const row = layout.questions[i];
          assert.equal(row.number, q.number);
          assert.ok(q.stem.trim());
          assert.equal(
            text.slice(row.stemBase, row.stemBase + q.stem.length),
            q.stem,
          );
          q.options.forEach((option, j) => {
            assert.ok(option.trim());
            const { textBase } = row.options[j];
            assert.equal(
              text.slice(textBase, textBase + option.length),
              option,
            );
          });
        });
      }
    });
  }
