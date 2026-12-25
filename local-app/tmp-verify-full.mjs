import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
await page.goto("http://127.0.0.1:8087/?view=notes", { waitUntil: "networkidle" });
await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles("D:/graduation/日语精读203/release/日语精读203-导入-含学习记录-20261127.json");
await page.waitForTimeout(2500);
console.log("导入提示:", (await page.locator(".selection-hint").allInnerTexts()).join(" / ").slice(0, 160));
const ls = await page.evaluate(() => ({
  quiz: Object.keys(JSON.parse(localStorage.getItem("jp203.quiz.v1") || "{}").records || {}).length,
  explainArticles: Object.keys(JSON.parse(localStorage.getItem("jp203.explain.v1") || "{}").byArticle || {}).length,
  chatArticles: Object.keys(JSON.parse(localStorage.getItem("jp203.chat.v1") || "{}").byArticle || {}).length,
}));
console.log("localStorage:", JSON.stringify(ls));
await page.goto("http://127.0.0.1:8087/?view=quiz", { waitUntil: "networkidle" });
await page.waitForTimeout(600);
console.log("刷题页统计:", (await page.getByTestId("drill-stats").innerText()).replace(/\n/g, " "));
await page.goto("http://127.0.0.1:8087/?view=notes", { waitUntil: "networkidle" });
await page.waitForTimeout(500);
console.log("笔记卡片(词汇页):", await page.getByTestId("note-card").count());
await browser.close();
