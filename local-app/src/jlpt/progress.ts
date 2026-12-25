import { account, byPrefix, studyStore } from "../account/store";
import type { Progress } from "./review.mjs";

const key = "jp203.jlpt.v1";

export function loadProgress(): Progress {
  try {
    if (account) return Object.fromEntries(byPrefix("jlpt/").map(([k, raw]) => [k.slice(5), JSON.parse(raw)]));
    const value = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* 无存储权限时允许临时练习 */ }
  return {};
}

export function saveProgress(progress: Progress, value: Progress) {
  if (!account) return localStorage.setItem(key, JSON.stringify(value));
  for (const [id, entry] of Object.entries(value)) {
    if (entry !== progress[id]) studyStore.setItem("jlpt/" + id, JSON.stringify(entry));
  }
}
