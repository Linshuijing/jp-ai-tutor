/**
 * 划词「历年出现」的前端入口：检索逻辑在 shared/occurrences.mjs（与测试同源），这里只补类型转发。
 */
export { countByYear, findOccurrences } from "../../shared/occurrences.mjs";
export type { Occurrence } from "../../shared/occurrences.mjs";
