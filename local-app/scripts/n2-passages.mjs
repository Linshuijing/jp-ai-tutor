const starts = [55, 56, 57, 58, 59, 60, 63, 66, 69, 71, 74, 76];
const kinds = [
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
];

// 每行一个自然段。连续的 | 行组成表格，单元格之间的制表符也参与划句坐标。
export function splitPaper(paper, source) {
  const units = source
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/^# /m);
  if (units.shift() || units.length !== kinds.length)
    throw Error(paper.exam + " 应有 11 篇");
  return units.map((unit, i) => {
    const [name, ...lines] = unit.trim().split(/\r?\n/);
    const paragraphs = [],
      underlines = [],
      tables = [],
      annotations = [];
    const id = paper.id + "-" + String(i + 1).padStart(2, "0");
    for (let j = 0; j < lines.length; ) {
      const p = paragraphs.length;
      let text = lines[j++];
      if (text.startsWith("|")) {
        const rows = [text];
        while (lines[j]?.startsWith("|")) rows.push(lines[j++]);
        const cells = rows.map((r) => r.slice(1, -1).split("|"));
        const columns = cells[0].length;
        if (
          columns < 2 ||
          rows.some((r, k) => !r.endsWith("|") || cells[k].length !== columns)
        )
          throw Error(id + " 表格列数不一致");
        text = cells.map((row) => row.join("\t")).join("\n");
        tables.push({ p, columns, rows: rows.length });
      }
      let removed = 0;
      text = text.replace(/《([^《》]+)》/g, (_, quote, index) => {
        const start = index - removed;
        underlines.push({ p, start, end: start + quote.length });
        removed += 2;
        return quote;
      });
      if (!text.trim() || /[《》�]/.test(text))
        throw Error(id + " 正文或下划线无效");
      if (/^（注[０-９]*）[^：。]+：/.test(text)) annotations.push(p);
      paragraphs.push(text);
    }
    const readingQuestions = paper.readingQuestions.slice(
      starts[i] - 55,
      starts[i + 1] - 55,
    );
    const answerKey = Object.fromEntries(
      readingQuestions.map((q) => [q.number, String(q.answer)]),
    );
    if (
      !name ||
      !paragraphs.length ||
      readingQuestions.length !== starts[i + 1] - starts[i]
    )
      throw Error(id + " 缺少标题、正文或题目");
    return {
      ...paper,
      id,
      paperId: paper.id,
      passageIndex: i + 1,
      readingKind: kinds[i],
      title: "N2 " + paper.exam + " · " + kinds[i] + " · " + name,
      paragraphs,
      readingQuestions,
      underlines,
      tables,
      annotations,
      underlineSource: "manual",
      verificationStatus: "verified",
      notes:
        paper.exam === "2010-12" && i === 9
          ? ["第71—73题按原文和解析匹配选项"]
          : paper.exam === "2012-07" && i === 10
            ? [
                "扫描件的两行均印为１日パス。根据上方一日或两日的使用说明，第二行按２日パス整理。",
              ]
            : paper.exam === "2011-07" && i === 10
              ? ["B 社原卷方案流程图按分支整理为表格。"]
              : [],
      sources: [
        {
          ...paper.sources[0],
          access: "local PDF",
          locator:
            paper.exam +
            " N2 問題" +
            (i < 5 ? 10 : i < 8 ? 11 : i + 4) +
            " 第" +
            starts[i] +
            "题起",
        },
      ],
      conversion: {
        ...paper.conversion,
        status: "verified",
        questionCount: readingQuestions.length,
        answerKey,
      },
    };
  });
}
