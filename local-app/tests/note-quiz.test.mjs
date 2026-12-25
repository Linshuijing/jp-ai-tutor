import assert from "node:assert/strict";
import test from "node:test";

// 发布产物才是线上真正运行的代码
const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const {
  NOTE_QUIZ_MASTERY_MS,
  NOTE_QUIZ_MAX_INPUT_CHARS,
  NOTE_QUIZ_MAX_QUESTIONS,
  NOTE_QUIZ_MAX_NOTES,
  activeNoteMastery,
  batchNoteQuizInputs,
  buildNoteQuizMessages,
  buildNoteQuizReviewMessages,
  groupNoteEntries,
  groupNoteQuestionCount,
  hasMisalignedExplanation,
  isGroupNote,
  isExplanationInconsistent,
  isLowValueQuestion,
  isSelfAnsweringQuestion,
  mergeNoteQuestions,
  mergeNoteQuiz,
  noteKey,
  noteQuizId,
  noteQuestionQualityIssue,
  normalizeNoteQuizOutput,
  pendingNotes,
  questionStemKey,
  reviewNoteQuizQuestions,
  sanitizeNoteQuizBank,
  sanitizeNoteQuestions,
} = await import(new URL("shared/note-quiz.mjs", publishRoot));

const notes = [
  {
    id: "n1",
    title: "しっかり",
    body: "副词：扎实、牢牢；也可表示「确实、好好地」。与「がっちり」（体格、结构结实）不同。",
    book: "vocab",
    updatedAt: 100,
  },
  {
    id: "n2",
    title: "～に違いない",
    body: "接普通形，表示说话人有把握的推测，「一定是……」。",
    book: "grammar",
    updatedAt: 200,
  },
];

// 清单类笔记：一条笔记里列了多条近义表达（用户实际笔记「肯定」）
const groupNote = {
  id: "n3",
  title: "肯定",
  body: [
    "～ずにはいられない：不能不~",
    "～ざるをえない：不得不",
    "～かねない：有~可能（~かねる：不可能~）",
    "やむをえない：不得已~",
    "構（かま）わない：没关系",
    "～てもかまわない：就算~~也没关系",
  ].join("\n"),
  book: "grammar",
  updatedAt: 300,
};

const question = (over = {}) => ({
  noteId: "n1",
  stem: "「しっかり」的用法与下列哪一句最接近？",
  jp: "しっかり＿＿＿してください。",
  cn: "请好好地做。",
  options: ["覚えて", "忘れて", "逃げて", "諦めて"],
  ans: 0,
  explain: "「しっかり」表示扎实、好好地，修饰动作时与「覚えて」搭配最自然。",
  ...over,
});

const idiomOptions = ["身に余る光栄", "身分が高い", "身の程を知らない", "身に覚えがある"];
const leakingIdiom = question({
  stem: "『身に余る』是什么意思？",
  jp: "",
  options: idiomOptions,
  explain: "「身に余る光栄」表示受到超出自己应得的礼遇，常用来表达谦逊。",
});

const translation = (over = {}) => ({
  noteId: "n1",
  kind: "ja-zh",
  source: "大事なことなので、しっかり覚えておいてください。",
  options: [
    "这件事很重要，请务必记牢。",
    "这件事很简单，记不记都可以。",
    "这件事很重要，不过我已经忘了。",
    "这件事很重要，所以我会仔细讲解。",
  ],
  ans: 0,
  ...over,
});

const chineseToJapanese = translation({
  noteId: "n2",
  kind: "zh-ja",
  source: "会议一定已经结束了。",
  options: ["会議はまだ続いている。", "会議はもう終わったに違いない。", "会議を早く終わらせたい。", "会議はまだ始まっていない。"],
  ans: 1,
});


test("note-quiz: 笔记版本键与待出题队列", () => {
  assert.equal(noteKey(notes[0]), "n1@100");
  // 编辑后的同一条笔记算新版本
  assert.equal(noteKey({ ...notes[0], updatedAt: 101 }), "n1@101");

  assert.equal(pendingNotes(notes, {}).length, 2);
  assert.deepEqual(
    pendingNotes(notes, { "n1@100": 1 }).map((note) => note.id),
    ["n2"],
  );
  // 标题+正文太短的笔记不出题
  assert.equal(pendingNotes([{ id: "x", title: "あ", body: "", updatedAt: 1 }], {}).length, 0);
});


test("note-quiz: 题目 id 稳定，同笔记同题干只生成一个 id", () => {
  const a = noteQuizId("n1", "题干 A");
  assert.equal(a, noteQuizId("n1", " 题干 A "));
  assert.notEqual(a, noteQuizId("n2", "题干 A"));
  assert.match(a, /^nq-[0-9a-f]{8}$/);
});


test("note-quiz: 清洗模型输出（含代码围栏、越界答案、未知笔记、重复题）", () => {
  const raw = [
    "```json",
    JSON.stringify({
      questions: [
        translation(),
        translation(),
        translation({ ans: 9 }),
        translation({ noteId: "unknown" }),
        chineseToJapanese,
        translation({ source: "しっかり準備してください。" }),
        translation({ source: "しっかり復習してください。" }),
      ],
    }),
    "```",
  ].join("\n");

  const { questions, dropped } = normalizeNoteQuizOutput(raw, notes);
  assert.equal(questions.length, 3);
  assert.deepEqual(
    questions.map((item) => item.noteId),
    ["n1", "n2", "n1"],
  );
  assert.equal(questions.filter((item) => item.noteId === "n1").length, 2);
  assert.equal(questions[0].ansText, translation().options[0]);
  assert.equal(questions[0].jp, translation().source);
  assert.equal(questions[1].source, chineseToJapanese.source);
  assert.equal(questions[1].jp, "");
  assert.equal(questions[1].ans, 1);
  assert.equal(questions[1].explain, undefined);
  assert.equal(dropped, 4);
  for (const item of questions) {
    assert.equal(item.options.length, 4);
    assert.equal(item.options[item.ans], item.ansText);
    assert.match(item.id, /^nq-/);
  }
});


test("note-quiz: 无法解析的输出返回空题而不是抛错", () => {
  assert.deepEqual(normalizeNoteQuizOutput("不是 JSON", notes), { questions: [], dropped: 0 });
  assert.deepEqual(normalizeNoteQuizOutput("{\"questions\":[]}", notes), { questions: [], dropped: 0 });
});


test("note-quiz: 单批题量与笔记数都有上限", () => {
  const many = Array.from({ length: 14 }, (_, i) =>
    translation({ source: `注意点が ${i} 個あるので、しっかり覚えておいてください。` }),
  );
  const { questions } = normalizeNoteQuizOutput({ questions: many }, notes);
  assert.equal(questions.length, Math.min(NOTE_QUIZ_MAX_QUESTIONS, 2)); // n1 最多 2 题
  assert.ok(questions.length <= NOTE_QUIZ_MAX_QUESTIONS);

  const longNotes = Array.from({ length: 20 }, (_, i) => ({
    id: `n${i}`,
    title: "标".repeat(400),
    body: "文".repeat(2000),
    book: "vocab",
  }));
  const messages = buildNoteQuizMessages(longNotes);
  assert.ok(messages[1].content.length < 12_000, `提示词过长：${messages[1].content.length}`);
  assert.equal((messages[1].content.match(/"id":/g) ?? []).length, NOTE_QUIZ_MAX_NOTES);
});

test("note-quiz: 一键出题为超过 24 条的笔记分批，所有笔记都被送出", () => {
  const input = Array.from({ length: 30 }, (_, i) => ({
    ...(i % 2 === 0 ? notes[0] : groupNote),
    id: `batch-note-${i}`,
  }));
  input[29].body = "文".repeat(NOTE_QUIZ_MAX_INPUT_CHARS + 1);
  const batches = batchNoteQuizInputs(input);
  assert.deepEqual(batches.flat().map(noteKey), input.map(noteKey));
  assert.ok(batches.length > 3);
  for (const batch of batches) {
    assert.ok(batch.length > 0 && batch.length <= NOTE_QUIZ_MAX_NOTES);
    assert.ok(batch.reduce((sum, note) => sum + note.title.length + note.body.length, 0) <= NOTE_QUIZ_MAX_INPUT_CHARS);
    assert.ok(batch.reduce((sum, note) => sum + (isGroupNote(note) ? groupNoteQuestionCount(note) : 1), 0) <= NOTE_QUIZ_MAX_QUESTIONS);
  }
});

test("note-quiz: 掌握状态持续 72 小时，提前恢复后导入旧备份也不再暂停", () => {
  const at = 1000;
  const marked = { mastery: { n1: { at, mastered: true } } };
  const until = at + 72 * 60 * 60 * 1000;
  assert.equal(NOTE_QUIZ_MASTERY_MS, until - at);
  const clean = sanitizeNoteQuizBank(mergeNoteQuiz({}, marked));
  assert.equal(activeNoteMastery(clean.mastery, until - 1).get("n1"), until);
  assert.equal(activeNoteMastery(clean.mastery, until).size, 0);
  const resumed = { mastery: { n1: { at: at + 1, mastered: false } } };
  for (const merged of [mergeNoteQuiz(marked, resumed), mergeNoteQuiz(resumed, marked)]) {
    assert.equal(activeNoteMastery(merged.mastery, at + 2).size, 0);
  }
  assert.deepEqual(sanitizeNoteQuizBank(mergeNoteQuiz({}, {})).mastery, {});
});


test("note-quiz: 备份合并按 id 去重、已出题记录取较新时间、保留高分标记", () => {
  const oldId = noteQuizId("n1", "旧题干");
  const newId = noteQuizId("n2", "新题");
  const merged = mergeNoteQuiz(
    { used: { "n1@100": 5 }, questions: [{ ...question(), id: oldId, at: 1 }], ratings: { [oldId]: 1 } },
    {
      used: { "n1@100": 9, "n2@200": 3 },
      questions: [
        { ...question(), id: oldId, at: 2 },
        { ...question({ noteId: "n2" }), id: newId, at: 3 },
      ],
      ratings: { [newId]: 1 },
    },
  );
  assert.equal(merged.used["n1@100"], 9);
  assert.equal(merged.used["n2@200"], 3);
  assert.equal(merged.questions.length, 2);
  assert.equal(merged.questions[0].at, 2);
  assert.equal(merged.ratings[oldId], 1);
  assert.equal(merged.ratings[newId], 1);
});

test("note-quiz: 题干归一化忽略标点与空白", () => {
  assert.equal(questionStemKey("「しっかり」的 用法？"), questionStemKey("しっかり的用法"));
  assert.equal(questionStemKey("Ａ　Ｂ"), "ab");
});

test("note-quiz: 合并时按题干去重，重出时整条笔记替换", () => {
  const first = { ...question(), id: "a1", noteId: "n1", at: 1 };
  const sameStemOtherNote = { ...question(), id: "a2", noteId: "n2", at: 2 };
  const merged = mergeNoteQuestions([first], [sameStemOtherNote]);
  assert.equal(merged.added, 0);
  assert.equal(merged.skipped, 1);
  assert.deepEqual(merged.questions.map((q) => q.id), ["a1"]);

  const second = { ...question(), id: "a3", noteId: "n1", stem: "换一个问法：しっかり 该选哪句？", at: 3 };
  const replaced = mergeNoteQuestions(
    [first, second],
    [{ ...question(), id: "a4", noteId: "n1", stem: "重新出的题：がっちり 与 しっかり 的区别？", at: 4 }],
    ["n1"],
  );
  assert.deepEqual(replaced.questions.map((q) => q.id), ["a4"]);
  assert.equal(replaced.added, 1);
});

test("note-quiz: 已经出过的题干会写进提示词（重出换角度）", () => {
  const messages = buildNoteQuizMessages(notes, ["旧题干 A", "旧题干 B"]);
  assert.match(messages[1].content, /已经出现过/);
  assert.match(messages[1].content, /旧题干 A/);
});

test("note-quiz: 跨笔记的同一道新题只保留一份", () => {
  const duplicate = translation({ noteId: "n2" });
  const { questions } = normalizeNoteQuizOutput({ questions: [translation(), duplicate] }, notes);
  assert.equal(questions.length, 1);
});

test("note-quiz: 题干模板相同但例句不同，算两道不同的题", () => {
  const template = "「しっかり」的用法与下列哪一句最接近？";
  const a = { ...question(), id: "b1", noteId: "n1", stem: template, at: 1 };
  const b = { ...question(), id: "b2", noteId: "n1", stem: template, jp: "もっとしっかり＿＿＿。", at: 2 };
  const merged = mergeNoteQuestions([a], [b]);
  assert.equal(merged.added, 1);
  assert.deepEqual(merged.questions.map((q) => q.id), ["b1", "b2"]);
});

test("note-quiz: 题干、例句、选项全都相同才判重复", () => {
  const a = { ...question(), id: "c1", noteId: "n1", at: 1 };
  const same = { ...question(), id: "c2", noteId: "n1", at: 2 };
  const merged = mergeNoteQuestions([a], [same]);
  assert.equal(merged.added, 0);
  assert.equal(merged.skipped, 1);
});

test("note-quiz: 题目 id 把例句纳入哈希", () => {
  assert.notEqual(noteQuizId("n1", "同一题干", "例句一"), noteQuizId("n1", "同一题干", "例句二"));
});

test("note-quiz: 答案直接写在题干里的词义题会被丢弃", () => {
  const bad = {
    noteId: "n1",
    stem: "「コラム」的意思与下列哪一项最接近？",
    jp: "新聞の＿＿を毎週読んでいる。",
    cn: "每周读报纸的专栏。",
    options: ["ジャーナリズム", "コラム", "ハガキ", "メシ"],
    ans: 1,
    explain: "コラム是报纸的专栏。",
  };
  assert.equal(isSelfAnsweringQuestion(bad.stem, bad.options, bad.ans), true);
  assert.deepEqual(sanitizeNoteQuestions([{ ...bad, id: "leak" }]), []);
});

test("note-quiz: 正确项独占题干里的表达，补上搭配、标点或长句仍算泄题", () => {
  const padded = {
    ...leakingIdiom,
    stem: "身に余る是什么意思？",
    options: ["そのようなお言葉をいただき、身に余る光栄です。", ...idiomOptions.slice(1)],
  };
  const spaced = { ...leakingIdiom, stem: "「 身 に 余 る 」是什么意思？" };
  for (const item of [leakingIdiom, padded, spaced]) {
    assert.equal(isSelfAnsweringQuestion(item.stem, item.options, item.ans, item.jp), true);
    assert.equal(noteQuestionQualityIssue(item), "题干或例句泄露答案");
    assert.deepEqual(sanitizeNoteQuestions([{ ...item, id: "leak" }]), []);
  }
});

test("note-quiz: 日语例句复现填空答案或加粗词被正确项独占时丢弃", () => {
  const jp = "身に余るお言葉をいただき、＿＿光栄です。";
  const options = ["身に余る", "この上ない", "思いがけない", "言葉にできない"];
  assert.equal(isSelfAnsweringQuestion("选最合适的表达。", options, 0, jp), true);
  assert.equal(isSelfAnsweringQuestion("加粗部分是什么意思？", idiomOptions, 0, "この賞は**身に余る**ものです。"), true);
  assert.equal(isSelfAnsweringQuestion("如何理解标出的表达？", idiomOptions, 0, "この賞は〖身に余る〗ものです。"), true);
  assert.equal(isSelfAnsweringQuestion("选最合适的表达。", ["取らをえない", ...options.slice(1)], 0, "取ら＿＿をえない。"), false);
});

test("note-quiz: 过滤无语境的词义题，同时保留有语境的释义", () => {
  const meaning = {
    ...leakingIdiom,
    options: ["自分にはもったいないと感じている", "受賞が意外で驚いている", "努力が報われたと感じている", "人前で表彰されるのをためらっている"],
    explain: "「自分にはもったいないと感じている」体现说话人认为自己配不上这份荣誉。",
  };
  const contextual = { ...meaning, jp: "まだ何も成し遂げていない私には、この賞は**身に余る**ものです。" };
  const usageOptions = ["勝手に私の机を使わないでください。", "新しい台所はまだ勝手がわからない。", "あの人はずいぶん勝手な人だ。", "勝手にしろと言われた。"];
  assert.deepEqual(sanitizeNoteQuestions([{ ...meaning, id: "bare" }]), []);
  assert.equal(sanitizeNoteQuestions([{ ...contextual, id: "context" }]).length, 1);
  assert.equal(isSelfAnsweringQuestion("「勝手」在哪一句里表示未经他人同意？", usageOptions, 0), false);
  assert.equal(isSelfAnsweringQuestion("「しっかり」的用法与下列哪一句最接近？", ["しっかり覚えてください。", "早速試してみる。", "あえて聞き返した。", "じっと待っている。"], 0), true);
});

test("note-quiz: 存量题被全部过滤后，来源笔记可重新出题", () => {
  const bank = {
    used: { "note@imported@100": 10, "n2@200": 20, "deleted@300": 30 },
    questions: [
      { ...leakingIdiom, id: "leak", noteId: "note@imported" },
      { ...leakingIdiom, id: "another-leak", noteId: "n2" },
      { ...question({ stem: "请选择能使句子完整的一项。", jp: "試験の内容をしっかり＿＿おいてください。" }), id: "good", noteId: "n2" },
    ],
    ratings: { leak: 1, good: 1 },
  };
  const clean = sanitizeNoteQuizBank(bank);
  assert.deepEqual(clean.used, { "n2@200": 20, "deleted@300": 30 });
  assert.deepEqual(clean.ratings, { good: 1 });
  assert.deepEqual(clean.questions.map(({ id }) => id), ["good"]);
});

test("note-quiz: 新题要求四个不同的非空选项与有效答案下标", () => {
  const { options } = translation();
  for (const invalid of [
    translation({ options: ["", ...options.slice(1)] }),
    translation({ options: [options[0], options[0].replace("。", "！"), ...options.slice(2)] }),
    translation({ options: options.slice(0, 3) }),
    translation({ ans: null }),
  ]) {
    assert.deepEqual(normalizeNoteQuizOutput([invalid], notes), { questions: [], dropped: 1 });
  }
});

test("note-quiz: 同词用法辨析题从存量题和新题中滤除", () => {
  const good = {
    noteId: "n1",
    stem: "「しっかり」的用法与下列哪一句最接近？",
    jp: "",
    cn: "",
    options: ["しっかり覚えてください。", "しっかりした造りだ。", "荷物をしっかり縛っておく。", "彼女はしっかりしている。"],
    ans: 0,
    explain: "「しっかり覚えてください」里的「しっかり」修饰动作，表示扎实、好好地。",
  };
  assert.equal(isSelfAnsweringQuestion(good.stem, good.options, good.ans), false);
  assert.equal(noteQuestionQualityIssue(good), "同一表达的用法辨析");
  assert.deepEqual(sanitizeNoteQuestions([{ ...good, id: "legacy" }]), []);
  assert.deepEqual(normalizeNoteQuizOutput([good], notes), { questions: [], dropped: 1 });
});

test("note-quiz: 考原形/词形的题会被丢弃", () => {
  const bad = {
    noteId: "n1",
    stem: "「素晴らしく」的原形是下列哪一个？",
    jp: "",
    cn: "",
    options: ["素晴らしさ", "素晴らしい", "素晴らしくて", "素晴らしく"],
    ans: 1,
    explain: "素晴らしく 的原形是 素晴らしい。",
  };
  assert.equal(isLowValueQuestion(bad.stem, bad.options), true);
  assert.deepEqual(sanitizeNoteQuestions([{ ...bad, id: "form" }]), []);
});

test("note-quiz: 四个选项只是同一词不同活用时也丢弃", () => {
  assert.equal(isLowValueQuestion("下面哪一个是正确的形式？", ["食べる", "食べた", "食べて", "食べない"]), true);
  assert.equal(isLowValueQuestion("「しっかり」在句中是什么意思？", ["扎实地", "突然", "安静地", "缓慢地"]), false);
  // 同一个词的不同搭配（辨析题最需要的选项）不能被误判成考词形
  assert.equal(
    isLowValueQuestion("「勝手」在下面哪一句中表示“任意、随便”的意思？", [
      "勝手がわからない。",
      "勝手に使わないでください。",
      "勝手な人だ。",
      "勝手にしろ。",
    ]),
    false,
  );
});

test("note-quiz: 提示词以双向翻译为主，保留基础语境填空", () => {
  const messages = buildNoteQuizMessages(notes, []);
  assert.match(messages[0].content, /ja-zh（日译汉）/);
  assert.match(messages[0].content, /zh-ja（汉译日）/);
  assert.match(messages[0].content, /cloze（基础语境填空）/);
  assert.match(messages[0].content, /原形/);
});

test("note-quiz: 解析把正确项安在错误字母上会被丢弃", () => {
  const bad = {
    noteId: "n1",
    stem: "下面哪一句中的「つまり」表示“换一种说法”的逻辑关系？",
    jp: "",
    cn: "",
    options: [
      "つまり、君の意見は反対ということだね。",
      "彼は来ない。つまり、忙しいのだろう。",
      "雨が降った。つまり、試合は中止だ。",
      "彼は私の兄、つまり長男です。",
    ],
    ans: 3,
    explain: "A项用「長男」解释「兄」，符合。B项是结果结论，C项是推测原因，均不是换一种说法。",
  };
  assert.equal(hasMisalignedExplanation(bad.ans, bad.explain), true);
  assert.deepEqual(sanitizeNoteQuestions([{ ...bad, id: "misaligned" }]), []);
});

test("note-quiz: 「A项不符合」不算解析错位", () => {
  assert.equal(hasMisalignedExplanation(3, "A项虽然也有替换，但不符合题干的归纳标准。"), false);
  assert.equal(hasMisalignedExplanation(0, "A项直接引用原句，符合题干。"), false);
});

test("note-quiz: 命题提示要求核对逻辑关系与译文的唯一性", () => {
  const messages = buildNoteQuizMessages(notes, []);
  assert.match(messages[0].content, /肯否.*因果方向/);
  assert.match(messages[0].content, /两个通顺且意思一致的译文/);
});

test("note-quiz: 清单类笔记被识别，提示词要求各题分别考查一个条目", () => {
  assert.equal(isGroupNote(groupNote), true);
  assert.equal(isGroupNote(notes[0]), false);
  // 一条笔记只有两三条释义、没有分行清单，不算清单类
  assert.equal(isGroupNote({ body: "接普通形，表示有把握的推测。「一定是……」" }), false);

  // 6 条 → 3 题（每 2 个表达 1 题）；8 条封顶 4 题
  assert.equal(groupNoteEntries(groupNote).length, 6);
  assert.equal(groupNoteQuestionCount(groupNote), 3);
  assert.equal(groupNoteQuestionCount({ body: "A：1\nB：2\nC：3\nD：4" }), 2);
  assert.equal(
    groupNoteQuestionCount({ body: ["A：1", "B：2", "C：3", "D：4", "E：5", "F：6", "G：7", "H：8"].join("\n") }),
    4,
  );

  const messages = buildNoteQuizMessages([groupNote, notes[0]], []);
  assert.match(messages[1].content, /"group": true/);
  assert.match(messages[1].content, /"items"/);
  assert.match(messages[1].content, /"questions": 3/);
  assert.match(messages[0].content, /挑不同条目独立考查/);
});

test("note-quiz: 清单类笔记按条目数封顶，普通笔记仍封顶 2 题", () => {
  const sentences = [
    "責任を取らざるを得ない。",
    "彼は笑わずにはいられなかった。",
    "このままだと事故が起こりかねない。",
    "荷物はここに置いてもかまわない。",
  ];
  const groupQuestions = sentences.map((source) => translation({ noteId: "n3", source }));
  const g = normalizeNoteQuizOutput({ questions: groupQuestions }, [groupNote]);
  // 6 条清单 → 3 题，第 4 题丢弃
  assert.equal(g.questions.length, 3);
  assert.equal(g.dropped, 1);

  const plain = [0, 1, 2].map((i) =>
    translation({ source: `この ${i} 点をしっかり復習してください。` }),
  );
  const p = normalizeNoteQuizOutput({ questions: plain }, [notes[0]]);
  assert.equal(p.questions.length, 2);
  assert.equal(p.dropped, 1);
});


// 用户实际遇到的错位：解析用中文转述选项内容，字母与内容对不上（「勝手」题）
const katsu = {
  noteId: "n1",
  stem: "「勝手」在下面哪一句中表示“任意、随便”的意思？",
  jp: "",
  cn: "",
  options: ["勝手がわからない。", "勝手に使わないでください。", "勝手な人だ。", "勝手にしろ。"],
  ans: 1,
  explain:
    "「勝手に」作副词表示“任意、随便”，A项“请不要随便使用”符合。B项「勝手がわからない」是“不熟悉情况”，C项「勝手な」是“自私的”，D项是“随你便”，均非“任意”义。",
};

test("note-quiz: 解析只做中文转述、没引用正确选项原文 → 判为错位并丢弃", () => {
  assert.equal(isExplanationInconsistent(katsu), true);
  assert.equal(isExplanationInconsistent(katsu, true), true);
  // 存量数据（含导入的备份）同样会被清掉
  assert.equal(sanitizeNoteQuestions([{ ...katsu, id: "nq-legacy", noteId: "n1" }]).length, 0);
});

test("note-quiz: 同词用法题即使解析没有错位也会滤除", () => {
  const good = {
    ...katsu,
    explain:
      "「勝手に使わないでください」里的「勝手に」是副词，表示任意、随便地做某事，用于劝阻，符合题干。「勝手がわからない」是不熟悉情况，「勝手な人」是自私的，「勝手にしろ」是随你便。",
  };
  assert.equal(isExplanationInconsistent(good), false);
  assert.equal(isExplanationInconsistent(good, true), false);
  assert.equal(noteQuestionQualityIssue(good), "同一表达的用法辨析");
  assert.deepEqual(sanitizeNoteQuestions([{ ...good, id: "legacy" }]), []);
});

test("note-quiz: 把「符合」安到干扰项上 → 判为错位", () => {
  const bad = {
    ...katsu,
    options: ["断る", "引き受ける", "諦める", "逃げる"],
    ans: 1,
    explain: "「引き受ける」在这里表示不得不接受，符合题干。「断る」符合题干，所以也正确。",
  };
  assert.equal(isExplanationInconsistent(bad), true);
});

test("note-quiz: 解析里用字母指代选项 → strict 模式直接丢弃", () => {
  const withLetter = {
    ...katsu,
    options: ["断る", "引き受ける", "諦める", "逃げる"],
    ans: 1,
    explain: "「引き受ける」表示不得不接受，符合题干。B项「諦める」不符合，A项「断る」也不符合。",
  };
  assert.equal(isExplanationInconsistent(withLetter), false);
  assert.equal(isExplanationInconsistent(withLetter, true), true);
  assert.deepEqual(sanitizeNoteQuestions([{ ...withLetter, id: "strict" }], { strict: true }), []);
});

test("note-quiz: 复核解析引用选项片段应通过，引用与正确选项无关才判错位", () => {
  const candidate = {
    kind: "ja-zh",
    source: "そんなに無理を続けると、体を壊しかねない。",
    options: ["那样一直勉强下去的话，可能会搞坏身体。", "那样一直勉强下去的话，一定会搞坏身体。", "那样勉强下去也不会搞坏身体。", "身体搞坏之前不要再勉强了。"],
    ans: 0,
  };
  // 引用了原句关键表达 + 正确选项的片段（线上被误杀的真实形态）
  assert.equal(
    isExplanationInconsistent(
      { ...candidate, explain: "「かねない」表示有可能发生不好的结果，与「可能会搞坏身体」一致。" },
      true,
    ),
    false,
  );
  // 引用选项全文同样通过
  assert.equal(
    isExplanationInconsistent(
      { ...candidate, explain: "原句表示可能有坏结果，与「那样一直勉强下去的话，可能会搞坏身体。」一致。" },
      true,
    ),
    false,
  );
  // 解析引用的都是别的选项 → 判为错位
  assert.equal(
    isExplanationInconsistent(
      { ...candidate, explain: "「一定会搞坏身体」语气确定，符合题干。" },
      true,
    ),
    true,
  );
  // 完全没有「」引用 → 判为错位
  assert.equal(isExplanationInconsistent({ ...candidate, explain: "这个选项最贴切。" }, true), true);
  // 把「符合」安到别的完整选项上 → 判为错位
  assert.equal(
    isExplanationInconsistent(
      {
        ...candidate,
        explain: "「那样一直勉强下去的话，可能会搞坏身体。」成立；「那样一直勉强下去的话，一定会搞坏身体。」符合。",
      },
      true,
    ),
    true,
  );
});

test("note-quiz: 复核通过的题不会被解析校验误杀", () => {
  const candidate = {
    ...translation(),
    id: "nq-fragment",
    kind: "ja-zh",
    source: "この映画を見ると、誰でも涙を流さずにはいられないだろう。",
    options: [
      "看了这部电影，无论是谁都会忍不住流泪吧。",
      "看了这部电影，谁也忍不住流泪。",
      "这部电影让人不想流泪。",
      "看了这部电影，大家都觉得无聊。",
    ],
    ans: 0,
  };
  const { questions } = normalizeNoteQuizOutput([candidate], notes);
  assert.equal(questions.length, 1);
  const kept = reviewNoteQuizQuestions(
    JSON.stringify({
      reviews: [
        {
          id: questions[0].id,
          matches: [true, false, false, false],
          explain: "「涙を流さずにはいられない」表示情不自禁地流泪，与「忍不住流泪」一致。",
        },
      ],
    }),
    questions,
  );
  assert.equal(kept.length, 1);
});

test("note-quiz: 检查翻译方向、空位数量以及填空原句泄题", () => {
  const cloze = translation({
    kind: "cloze",
    source: "明日までにこの申込書を____ください。",
    options: ["提出して", "間に合って", "参加して", "欠席して"],
  });
  const parsed = normalizeNoteQuizOutput([cloze], notes);
  assert.equal(parsed.questions[0].jp, "明日までにこの申込書を＿＿ください。");
  for (const invalid of [
    translation({ source: "请务必记牢。" }),
    translation({ options: chineseToJapanese.options }),
    { ...chineseToJapanese, source: "会議はもう終わった。" },
    { ...chineseToJapanese, options: translation().options },
    { ...cloze, source: "明日までにこの申込書を提出してください。" },
    { ...cloze, source: "＿＿までにこの申込書を＿＿ください。" },
    { ...cloze, source: "提出してほしいので、ここで＿＿ください。" },
    { ...cloze, source: "大雨のため、今日の試合の開催を＿＿。", options: ["見送った", "見送られた", "見送らせた", "見送ってもらった"] },
  ]) {
    assert.deepEqual(normalizeNoteQuizOutput([invalid], notes), { questions: [], dropped: 1 });
  }
});

test("note-quiz: 汉译日不能只靠请求与义务句尾区分选项", () => {
  const item = {
    ...chineseToJapanese,
    source: "请务必在周五当天提交这份申请书。",
    options: [
      "金曜日当日に必ずこの申込書を提出してください。",
      "金曜日当日に必ずこの申込書を提出しなければなりません。",
      "金曜日当日に必ずこの申込書を受け取ってください。",
      "土曜日にこの申込書を提出してください。",
    ],
    ans: 0,
  };
  assert.deepEqual(normalizeNoteQuizOutput([item], notes), { questions: [], dropped: 1 });
  item.options[1] = "木曜日になる前にこの申込書を提出しなければなりません。";
  assert.equal(normalizeNoteQuizOutput([item], notes).questions.length, 1);
});

test("note-quiz: 独立复核只收到作答时可见的信息", () => {
  const { questions: [candidate] } = normalizeNoteQuizOutput([translation()], notes);
  const [system, user] = buildNoteQuizReviewMessages([{ ...candidate, explain: "原解释" }]);
  const { id, kind, source, options } = candidate;
  assert.deepEqual(JSON.parse(user.content), { questions: [{ id, kind, source, options }] });
  assert.match(system.content, /所有成立的选项均标 true/);
  assert.match(system.content, /逐字引用选中的完整选项/);
  assert.match(system.content, /不要用 A／B／C／D 指代/);
});

test("note-quiz: 只保留独立复核一致且解析对应正确选项的题", () => {
  const { questions } = normalizeNoteQuizOutput([translation(), chineseToJapanese], notes);
  const [jaZh, zhJa] = questions;
  const jaZhReview = {
    id: jaZh.id,
    matches: [true, false, false, false],
    explain: `「しっかり覚えておいて」是提醒对方务必记住，所以应选「${jaZh.ansText}」。`,
  };
  const zhJaReview = {
    id: zhJa.id,
    matches: [false, true, false, false],
    explain: `「に違いない」表达把握很大的推断，所以是「${zhJa.ansText}」。`,
  };
  const verify = (...reviews) => reviewNoteQuizQuestions(JSON.stringify({ reviews }), questions);
  assert.equal(verify(jaZhReview, zhJaReview).length, 2);
  assert.equal(sanitizeNoteQuestions(verify(jaZhReview, zhJaReview)).length, 2);
  assert.deepEqual(sanitizeNoteQuestions(questions), []);
  for (const badReview of [
    { ...jaZhReview, matches: [false, false, false, false] },
    { ...jaZhReview, matches: [true, true, false, false] },
    { ...jaZhReview, matches: [false, true, false, false] },
    { ...jaZhReview, matches: [1, false, false, false] },
    { ...jaZhReview, matches: [true, false, false] },
    { ...jaZhReview, explain: `「${jaZh.options[1]}」符合原句。` },
    { ...jaZhReview, explain: `正确选项是 B 项「${jaZh.ansText}」。` },
    { ...jaZhReview, explain: `答案是Ｂ。「${jaZh.ansText}」。` },
    { ...jaZhReview, explain: `「${jaZh.ansText}」和「${jaZh.options[1]}」都成立。` },
    { ...jaZhReview, explain: "" },
  ]) {
    assert.deepEqual(verify(badReview, zhJaReview).map(({ id }) => id), [zhJa.id]);
  }
  assert.deepEqual(verify(jaZhReview, jaZhReview), []);
  assert.deepEqual(reviewNoteQuizQuestions("invalid JSON", questions), []);
});
