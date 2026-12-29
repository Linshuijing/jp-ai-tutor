import assert from "node:assert/strict";
import { explainText } from "../../shared/explain-text.mjs";

export async function train(page, base, article) {
  const q = article.readingQuestions[0];
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto(base + "/?view=read&passage=" + article.id);
  await page.locator(".reading-training select").selectOption("1");
  await button("开始作答").click();
  await page.locator(".training-row").first().waitFor();
  const option = page.locator(".quiz-options .opt-text").first();
  const picked = await option.evaluate(el=>{
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return range.toString();
  });
  await page.locator(".timed-save").click();
  await page.getByText("存疑词句 · 1 处").waitFor();
  assert.equal(await page.locator(".explain-fab,.chat-fab,.translate-fab").count(),0);
  await button(q.number + " 选 " + "ABCD"[q.answer % 4]).click();
  await page.reload();
  await page.locator(".training-row").first().waitFor();
  assert.equal(
    await page.locator(".training-row [aria-pressed=true]").count(),
    1,
  );
  await button("交卷并判分").click();
  await page.getByText(/答对 0\/1/).waitFor();
  await page.locator(".timed-marks details button").first().click();
  await page.waitForFunction(t => window.getSelection()?.toString() === t,picked);
  await button("定位相关原句").click();
  const selected = await page.evaluate(() => window.getSelection().toString());
  assert.ok(selected && article.paragraphs.join("\n\n").includes(selected));
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url() === base + "/api/chat"),
    button("AI 逐项解析").click(),
  ]);
  const payload = res.request().postDataJSON();
  assert.equal(payload.articleId, article.id);
  assert.equal(
    explainText(article).slice(payload.focus.start, payload.focus.end),
    q.stem,
  );
  assert.equal(res.status(), 503);
  const quote=article.paragraphs[0].slice(0,16);
  await page.route('**/api/chat',route=>route.fulfill({json:{reply:'「'+quote+'」'}}));
  await button('AI 逐项解析').click();
  await button('定位AI 依据').click();
  assert.equal(await page.evaluate(()=>window.getSelection().toString()),quote);
  await button("返回选卷").click();
  await page.getByText("错题本 · 1 题").click();
  await page.getByText(/→ 重练本篇/).click();
  await button("开始作答").click();
  await button(q.number + " 选 " + "ABCD"[q.answer - 1]).click();
  await button("交卷并判分").click();
  await page.getByText(/答对 1\/1/).waitFor();
  await button("返回选卷").click();
  await page.getByText("错题本 · 0 题").waitFor();
  await page.goto(base + "/?view=read&passage=" + article.id);
  await button("重新练习").click();
  await page.clock.install();
  await page.locator(".reading-training select").selectOption("1");
  await button("开始作答").click();
  await page.clock.fastForward(61000);
  await page.getByText(/答对 0\/1 · 用时 60 秒/).waitFor();
  console.log("training ok");
}
