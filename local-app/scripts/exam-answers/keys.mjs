/**
 * 考研日语 203 真题客观题参考答案（2011—2026）——数据源。
 *
 * 真实性约定（务必遵守）：
 *   1. 这里只录入从公开解析资料逐题核对过的答案，不推断、不补全。
 *   2. 每个字母串对应「完型 1—20 / 阅读 21—40」，四个一组便于肉眼复核。
 *   3. `sources` 记录实际取用的公开来源；`confidence` 标注交叉核对强度。
 *   4. build.mjs 会把字母串按题号切分，并用 articles.json 里的选项原文反向校验：
 *      凡是选项数不足、答案下标越界、或选项为空的，一律构建失败。
 *
 * 参考来源（检索于 2026-12-13）：
 *   2011 本地 scripts/cloze/out/2011.source.txt（官方答案页）+ 百度文库 d3a3e310...
 *   2012 百度文库《2012 年日语参考答案》（21—25 原文误写为 6 字母 CDDAAA，取 CDDAA）
 *   2013 book118《2013年考研日语真题答案》max.book118.com/html/2023/0820/8021030012005123.shtm
 *   2014 微信公众号「真题天天练」2014 年真题参考答案；docin p-3467883451
 *   2015 book118 m.book118.com/html/2017/0428/103023832.shtm + 百度文库 df5c3299...
 *   2016 中公考研 wap.kaoyan365.cn/riyu/gg/117369.html
 *   2017 过级鸭逐题 guojiya.cn/exam/nej_203_2017 + book118 6025241050010215.shtm
 *   2018 过级鸭逐题 guojiya.cn/exam/nej_203_2018 + book118 8050025057004053.shtm（沪江勘误 Q25=A 吻合）
 *   2019 book118 max.book118.com/html/2025/0513/6051105002011125.shtm
 *   2020 book118 max.book118.com/html/2025/0513/8037067002007065.shtm
 *   2021 book118 max.book118.com/html/2025/0513/5111230002012203.shtm
 *   2022 book118 m.book118.com/html/2025/0513/7043136002010104.shtm
 *   2023 oya365《23年考研公共课203日语真题及答案》
 *   2024 新世界教育 newworld.tantuw.com/news/1477.html + 今日头条 7317926123785175562
 *   2025 中国考研网 m.chinakaoyan.com/info/article/id/585023.shtml（逐题给出选项文字）
 *   2026 微信公众号逐题解析答案串（Q1/2/3/9/10/19/20/35 八个校验点全中）+ sjds.net/636886.html
 */

/** @typedef {{cloze:string, reading:string, confidence:"high"|"medium", sources:string[], note?:string}} YearKey */

/** @type {Record<string, YearKey>} */
export const KEYS = {
  2011: {
    // 本地全文末尾自带官方答案页，与百度文库逐字一致
    cloze: "BCAAD ABCDC BDCAB BADDA",
    reading: "DBCCB DADBA CBAAD BDCCB", // 本站 2011 阅读文章未录题目，不参与切分
    confidence: "high",
    sources: ["scripts/cloze/out/2011.source.txt", "百度文库 2011 年考研日语真题答案"],
  },
  2012: {
    cloze: "BDADB CDCBD BDAAB BDACD",
    reading: "CDDAA CBACA BADAB AACDD",
    confidence: "medium",
    sources: ["百度文库 2012 年日语参考答案"],
    note: "原站 21—25 写作 CDDAAA（6 字母），系多打一个 A，按 CDDAA 录入。",
  },
  2013: {
    cloze: "CADBB DCBDA BCCDC ADADB",
    reading: "BACDA AACDD CABBB DCDCD",
    confidence: "medium",
    sources: ["book118 2013年考研日语真题答案.pdf"],
    note: "同源文档后半 OCR 混乱；速查表清晰，Q1=C（まで）与原文「−数十度まで下がり」吻合。",
  },
  2014: {
    cloze: "CAADA CBBDC ABDDC BACDB",
    reading: "DCDCB AABBC ABCBA BCADC",
    confidence: "medium",
    sources: ["微信公众号「真题天天练」2014 年真题参考答案", "docin 2014 年真题及解析"],
  },
  2015: {
    cloze: "DCCDA BCBAD AADBB ABDCC",
    reading: "BACBC ABBBA ADACB DCDDC",
    confidence: "medium",
    sources: ["book118 2015年考研日语答案.pdf", "百度文库 2015年考研日语答案"],
    note: "原页为表格，按 1—5/6—10 及阅读第 1—4 篇列读取。",
  },
  2016: {
    cloze: "BCBAD ACCAB DABCD CCBBA",
    reading: "BCBAB ABDBD DBCCA AADAA",
    confidence: "high",
    sources: ["中公考研 2016全国硕士研究生统考日语答案", "第二来源交叉一致"],
  },
  2017: {
    // 逐题答案来自过级鸭在线练习页；前 11 题与 book118 解析逐题一致
    cloze: "BABDA CBDCA DCDBA ADCBC",
    reading: "CBACA BADDC BDAAC CCBDD",
    confidence: "high",
    sources: ["过级鸭 guojiya.cn/exam/nej_203_2017 逐题答案", "book118 2017年考研日语203解析.pdf"],
  },
  2018: {
    // 逐题答案来自过级鸭；与 book118 逐题解析完全一致，沪江勘误 Q25=A 亦吻合
    cloze: "BADAB CADBC CBADB DCBAD",
    reading: "ACABA ADBDC DACCB CCDBD",
    confidence: "high",
    sources: ["过级鸭 guojiya.cn/exam/nej_203_2018 逐题答案", "book118 考研日语真题2018年.docx", "沪江网校 Q25 勘误"],
  },
  2019: {
    cloze: "CDBAC DDBAB ABCCB DAABD",
    reading: "DBADC CCBDD CAADC DDCBC",
    confidence: "high",
    sources: ["book118 2019年全国硕士研究生入学统一考试日语试题(参考答案)"],
  },
  2020: {
    cloze: "CBADB ABCCA BDAAC BADBD",
    reading: "BACDB ABBAB DACDB CADDC",
    confidence: "high",
    sources: ["book118 2020年全国硕士研究生入学统一考试日语试题(参考答案)"],
  },
  2021: {
    cloze: "ABACC BDDAC DBCBD DAABC",
    reading: "CBACB BCBDC BCADB CAADC",
    confidence: "high",
    sources: ["book118 2021年参考答案", "同源逐题解析交叉一致"],
  },
  2022: {
    cloze: "BCDBC BDAAD CAAAC DBCDC",
    reading: "CDDCA AACDA BACBB DDBAD",
    confidence: "high",
    sources: ["book118 2022年参考答案", "考后教师回忆版交叉一致"],
  },
  2023: {
    cloze: "DAABC DBACC DBCAB CDAAD",
    reading: "CABCC CDABC CABAD BCBAA",
    confidence: "medium",
    sources: ["oya365 23年考研公共课203日语真题及答案"],
  },
  2024: {
    cloze: "CABCD ABBCD DBABC DACAC",
    reading: "CDADC ABAAC BDBCD ABADC",
    confidence: "high",
    sources: ["新世界教育 2024年考研日语203参考答案", "今日头条 2024年考研日语203真题+答案"],
    note: "新世界版本漏列 Q31，按今日头条版本补 B，其余三家一致。",
  },
  2025: {
    cloze: "ABDAD AACBC DCCBC DDBAD",
    reading: "ACDAB ACDBC CDBDA CDBAA",
    confidence: "high",
    sources: ["中国考研网 2025考研公外日语真题答案解析(1-40) 逐题选项文字"],
  },
  2026: {
    cloze: "DCDAD BADCB ABBCC BCCDD",
    reading: "DBACD CCDAD BCCBB BCACD",
    confidence: "high",
    sources: ["微信公众号 2026 年 203 日语逐题解析答案串", "sjds.net 2026 年第 3 篇第 5 题解析"],
    note: "答案串 Q1=D Q2=C Q3=D Q9=C Q10=B Q19=D Q20=D Q35=B，与已知八个校验点全部吻合。",
  },
};

export const LETTERS = "ABCD";
