import type { Article } from "../types";

/**
 * 文章状态来自不同导入批次，页面只在这里解释一次。
 * 旧数据使用 ocr-needs-review，不能只匹配 needs_review。
 */
export type ArticleStatusTone = "verified" | "review" | "machine" | "unknown";

export function articleStatusTone(article: Pick<Article, "verificationStatus">): ArticleStatusTone {
  switch (article.verificationStatus) {
    case "verified":
      return "verified";
    case "web-supplemented-practice":
    case "ungraded":
    case "ocr-needs-review":
    case "needs_review":
      return "review";
    case "machine-reviewed":
      return "machine";
    default:
      return "unknown";
  }
}

export function articleStatusLabel(article: Pick<Article, "verificationStatus">): string {
  if (article.verificationStatus === "web-supplemented-practice") return "补证练习 · 参考答案";
  if (article.verificationStatus === "ungraded") return "原卷待核 · 不判分";
  switch (articleStatusTone(article)) {
    case "verified":
      return "已校对";
    case "machine":
      return "机器整理";
    case "review":
      return "待人工复核";
    default:
      return "状态待确认";
  }
}

export function articleStatusNotice(article: Pick<Article, "verificationStatus">): string | null {
  if (article.verificationStatus === "web-supplemented-practice") return "本场采用补证参考答案，仅供练习，不计入复习记录。";
  if (article.verificationStatus === "ungraded") return "本场题号重复且答案冲突。可计时作答、标记词句和复盘，不判分。";
  switch (articleStatusTone(article)) {
    case "review":
      return "本文包含 OCR 或转录内容，尚未完成逐字校对。可以先阅读和练习，遇到可疑字句请以原卷为准。";
    case "machine":
      return "本文已完成机器结构整理，仍可能存在未人工发现的字句或答案问题。";
    case "unknown":
      return "本文的校验状态尚未登记，讲解和答案仅作学习参考。";
    default:
      return null;
  }
}
