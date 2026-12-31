import { train } from "./train-browser.mjs";
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { explainText } from "../../shared/explain-text.mjs";

const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const { port } = probe.address();
probe.close();
await once(probe, "close");
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: ".qw-pages/publish",
  env: {
    ...process.env,
    BIND_HOST: "127.0.0.1",
    PORT: String(port),
    MODEL_API_KEY: "",
  },
  stdio: "inherit",
});
const base = "http://127.0.0.1:" + port;
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/?view=jlpt");
  await page.locator(".hi-guest").click();
  if (!process.env.JLPT_PREVIEW) {
    const filters = page.locator(".jlpt-filters select");
    await filters.first().selectOption("N3");
    await page.waitForFunction(() => document.querySelectorAll(".jlpt-filters select")[2]?.options.length === 31);
    for (const [date, submit, result] of [
      ["2020-12", "交卷并复盘", "已交卷 · 不判分"],
      ["2016-12", "交卷并对照参考答案", "参考结果"],
    ]) {
      await filters.nth(1).selectOption(date.slice(0,4));
      await filters.nth(2).selectOption("N3-" + date);
      await page.locator(".jlpt-units button").nth(1).click();
      const selector = page.getByLabel("选择 N3 阅读篇目");
      const id = "jlpt-n3-" + date + "-reading-02";
      assert.equal(await selector.inputValue(), id);
      await page.getByRole("button",{ name:"开始作答" }).click();
      await page.locator(".training-row button").nth(1).click();
      await page.reload();
      await page.locator(".training-row [aria-pressed=true]").waitFor();
      await page.getByRole("button",{ name:submit }).click();
      await page.locator(".reading-training [role=status]").filter({hasText:result}).waitFor();
      if (date === "2020-12") {
        assert.equal(await page.locator(".quiz-note, .training-result").count(),0);
        await page.getByText(/你的选择 A/).waitFor();
      } else await page.getByText(/与参考(一致|不同)/).waitFor();
      await page.getByText("返回选卷",{exact:true}).click();
      await page.locator(".jlpt-units button").first().waitFor();
      assert.equal(await filters.nth(2).inputValue(),"N3-" + date);
    }
    console.log("N3 timed, reference, ungraded and reload passed");
  }
  const units = [
    ...JSON.parse(readFileSync("data/n2-reading.json")).articles.filter(
      (a) => a.readingKind,
    ),
    ...JSON.parse(
      readFileSync(process.env.JLPT_PREVIEW || "data/jlpt-reading.json"),
    ).articles,
  ];
  const papers = Object.entries(
    Object.groupBy(units, (a) => a.id.slice(5, 15).toUpperCase()),
  );
  async function verify(page) {
    while (papers.length) {
      const [exam, rows] = papers.shift();
      await page
        .locator(".jlpt-filters select")
        .first()
        .selectOption(exam.slice(0, 2));
      await page
        .locator(".jlpt-filters select")
        .nth(1)
        .selectOption(exam.slice(3, 7));
      await page.locator(".jlpt-filters select").nth(2).selectOption(exam);
      await page.locator(".jlpt-units button").first().click();
      const selector = page.getByLabel(
        "选择 " + exam.slice(0, 2) + " 阅读篇目",
      );
      for (const a of rows) {
        await selector.selectOption(a.id);
        const body = page.locator(".article-body");
        await page.waitForFunction(
          (text) =>
            document.querySelector(".article-body")?.textContent === text,
          a.paragraphs.join("\n\n"),
        );
        assert.equal(await body.textContent(), a.paragraphs.join("\n\n"), a.id);
        await page.locator(".quiz-toggle").click();
        const targets = [];
        if (a.passageIndex === 1) targets.push(".quiz-options .opt-text");
        if (a.tables.length)
          targets.push(".passage-table [role=cell]:not(:empty)");
        if (a.underlines.length) targets.push(".article-body u");
        if (a.annotations.length) targets.push(".passage-note");
        for (const target of targets) {
          if(process.env.TRACE_SELECTION)console.log("checking",a.id,target);
          const quote = await page
            .locator(target)
            .last()
            .evaluate((el) => {
              const range = document.createRange();
              range.selectNodeContents(el);
              const selection = window.getSelection();
              selection.removeAllRanges();
              selection.addRange(range);
              document.dispatchEvent(new Event("selectionchange"));
              return range.toString();
            });
          const button = page
            .locator(".explain-fab")
            .filter({ hasText: quote.slice(0, 30) });
          const [response] = await Promise.all([
            page.waitForResponse((r) => r.url() === base + "/api/explain"),
            button.click(),
          ]);
          const { articleId, selection } = response.request().postDataJSON();
          assert.equal(articleId, a.id);
          assert.equal(selection.text, quote);
          assert.equal(
            explainText(a).slice(selection.start, selection.end),
            quote,
          );
          assert.equal(response.status(), 503);
        }
        assert.deepEqual(
          await page.locator(".quiz-no").allTextContents(),
          a.readingQuestions.map((q) => q.number + "．"),
        );
        const answers = await page
          .locator("details.quiz-note p")
          .allTextContents();
        assert.deepEqual(
          answers.slice(0, a.readingQuestions.length),
          a.readingQuestions.map(
            (q) =>
              q.number +
              "．" +
              "ABCD"[q.answer - 1] +
              "　" +
              q.options[q.answer - 1],
          ),
        );
      }
      await page.reload();
      await page.locator(".article-body").waitFor();
      assert.equal(await selector.inputValue(), rows.at(-1).id);
      await page.getByText("返回选卷", { exact: true }).click();
      await page.locator(".jlpt-units button").first().waitFor();
      assert.equal(
        await page.locator(".jlpt-filters select").nth(2).inputValue(),
        exam,
      );
      console.log(exam, "ok");
    }
  }
  if (!process.env.TRAIN_ONLY) await verify(page);
  await train(page, base, units[0]);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.kill();
}
