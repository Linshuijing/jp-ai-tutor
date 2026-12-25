import { writeFile } from "node:fs/promises";
import { lessons, levels, questionsFor, sources, shuffle } from "../shared/jlpt.mjs";

const level = process.argv[2] ?? "N2";
const selected = lessons.filter(l => l.level === level);
if (!levels.includes(level) || !selected.length) throw new Error("该等级暂无可导出的课文");
const data = {
  level, version: 1, status: "待人工校对",
  description: "原创课文、释义、听力脚本与练习。等级指读本难度，词汇按课文选取，语法参考见各条链接。非官方真题。",
  sources: sources.map(([name, url]) => ({ name, url })),
  lessons: selected.map(l => ({
    id: l.id, title: l.title, topic: l.topic, paragraphs: l.paragraphs,
    points: l.points, listeningScript: l.audio,
    questions: questionsFor(l).map(q => ({ ...q, options: shuffle(q.options) })),
  })),
};
const target = process.argv[3] || (level + "-reading.json");
await writeFile(target, JSON.stringify(data, null, 2) + "\n");
console.log(target, data.lessons.length, "篇", data.lessons.flatMap(l => l.questions).length, "题");
