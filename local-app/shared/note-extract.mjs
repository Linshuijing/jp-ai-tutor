/**
 * 笔记「AI 识图整理」的提示词与输出校验。
 *
 * 场景：用户在笔记本里上传讲义/教材/手写笔记的截图，模型读出图片里的日语内容，
 * **按语法点拆成多条笔记**（一条语法＝一条笔记），用户可以再逐条修改。
 *
 * 这里是纯确定性逻辑（提示词拼装 + JSON 校验），不调用模型、不引入依赖，
 * 服务端与测试共用；真正的模型调用在 server.mjs。
 */

/** 一次最多接收的图片张数 */
export const EXTRACT_MAX_IMAGES = 4;
/** 单张图片 data URL 的最大字符数（约 2.6MB 原始数据） */
export const EXTRACT_MAX_IMAGE_CHARS = 3_600_000;
/** 用户补充要求的最大长度 */
export const EXTRACT_MAX_INSTRUCTION = 800;
/** 一次最多产出多少条笔记（防止模型把一整本书都吐出来） */
export const EXTRACT_MAX_NOTES = 24;
export const EXTRACT_MAX_TITLE = 60;
export const EXTRACT_MAX_BODY = 1500;

const BOOKS = ["vocab", "grammar", "collocation"];

const SYSTEM_PROMPT = `你是考研日语 203 的笔记整理助手。用户会给你一张或多张日语学习材料的图片（教材、讲义、截图、手写笔记），你要把图中的内容整理成可直接复习的笔记。

整理规则：
1. **一条语法点一条笔记**：按语法形式拆分，不要把多个语法混在一条里；同一语法在图片不同位置重复出现时合并为一条。
2. 标题 = 语法形式或词条本身，尽量简洁，例如「～てしまう」「～ざるを得ない」「気が済む」；不要写「语法1」「笔记」这类泛称。
3. 正文用换行分成几行，按图片里实际有的信息组织，推荐顺序：
   接续：……
   意义：……
   例句：日文原句（照抄图片，不要改写）
   翻译：例句的中文翻译
   注意：易错点、与相近语法的区别（只在图片有依据时写）
4. 只整理图片中真实存在的内容，**不要编造例句、不要补充图片之外的语法**。字迹不清无法辨认的地方写「（字迹不清）」，不要猜。
5. 图书/单词表类图片：每个词条一条笔记；固定搭配放进 collocation，单个单词放进 vocab，语法点放进 grammar。
6. 用户给出的「额外要求」优先于以上格式要求（例如只要例句、要加假名注音、要用某种标题写法）。

输出要求：只输出一个 JSON 对象，不要代码块、不要解释文字。结构必须是：
{"notes":[{"book":"grammar","title":"～てしまう","body":"接续：……\\n意义：……\\n例句：……\\n翻译：……"}]}
book 只能是 "vocab" / "grammar" / "collocation"。`;

/**
 * 组装识图整理的提示词（system + user 文本）。
 * @param {{instruction?:string, imageCount?:number}} [input]
 */
export function buildExtractPrompt(input = {}) {
  const imageCount = Math.max(1, Number(input.imageCount) || 1);
  const instruction = String(input.instruction ?? "").trim().slice(0, EXTRACT_MAX_INSTRUCTION);
  const lines = [`图片共 ${imageCount} 张，请按上面的规则整理成笔记。`];
  if (instruction) {
    lines.push("", "用户的额外要求（优先遵守）：", instruction);
  }
  return { system: SYSTEM_PROMPT, user: lines.join("\n") };
}

/** 去掉 ```json 围栏与前后杂讯，尽量拿到 JSON 主体 */
export function stripJsonFence(text) {
  let value = String(text ?? "").trim();
  const fence = value.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) value = fence[1].trim();
  if (!value.startsWith("{") && !value.startsWith("[")) {
    const start = value.search(/[[{]/);
    if (start >= 0) {
      const open = value[start];
      const close = open === "{" ? "}" : "]";
      const end = value.lastIndexOf(close);
      if (end > start) value = value.slice(start, end + 1);
    }
  }
  return value;
}

const cleanLine = (value) => String(value ?? "").replace(/\r\n?/g, "\n").trim();

/**
 * 校验并规范化模型输出。
 * @param {unknown} raw 已 JSON.parse 的结果，或模型返回的原始字符串
 * @returns {{notes: Array<{book:string,title:string,body:string}>, problems: string[]}}
 */
export function normalizeExtractOutput(raw) {
  const problems = [];
  let data = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(stripJsonFence(raw));
    } catch {
      return { notes: [], problems: ["输出不是合法 JSON"] };
    }
  }
  const list = Array.isArray(data) ? data : Array.isArray(data?.notes) ? data.notes : null;
  if (!list) return { notes: [], problems: ["缺少 notes 数组"] };

  const notes = [];
  const seen = new Set();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const title = cleanLine(item.title).slice(0, EXTRACT_MAX_TITLE);
    const body = cleanLine(item.body).slice(0, EXTRACT_MAX_BODY);
    if (!title) {
      problems.push("有一条笔记缺少标题，已跳过");
      continue;
    }
    if (!body) {
      problems.push(`「${title}」正文为空，已跳过`);
      continue;
    }
    const book = BOOKS.includes(item.book) ? item.book : "grammar";
    const key = `${book}\u0000${title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    notes.push({ book, title, body });
    if (notes.length >= EXTRACT_MAX_NOTES) break;
  }
  if (notes.length === 0 && problems.length === 0) problems.push("模型没有给出可用的笔记");
  return { notes, problems };
}
