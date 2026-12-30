import { validateAnchor } from '../../prototypes/r2/contracts/validate.mjs'
import { hints, usage, inspect, library } from './lookup.mjs'

import { sentenceAround, sentenceRanges } from './sentence-structure.mjs'
import { nearby, contextNote } from './catalog.mjs'

// Notes are tied to the original paragraph order and article version.
const notes = {
  'rain@1': [
    '先找「図書室がある」的主干。下一句「ある朝」表示某天早晨。「見上げると」引出抬头时看到的景象，「今にも」和「降りそうだった」一起表示眼看就要下雨。',
    '「天気予報によると」交代消息来源。「続く」用普通形接「そうだ」，转述预报。后句「先週から読みかけていた」整体修饰「本」，指上周已开始读但没读完的书。',
    '「読めば読むほど」把动作程度和「雨の音が遠くなる」联系起来。「気がつくと」引出回过神来才发现的结果，「全部」提示读完了剩下的书页。',
    '「受付で」是借伞的地点。「雨の日にまたここへ来る」加「の」变成可评价的事情。「悪くない」用否定委婉表达认可。',
  ],
  'photo@1': [
    '「引っ越しの前に」交代时间，「一日中」表示持续一整天。后句「箱の中から」表示出现的起点，同一个「中」在这里读作なか。',
    '「眼鏡をかけて」先戴上眼镜，再仔细看。「祖母と一緒に」修饰「訪れた」，后面接「ことがある」说明曾经有过这段经历。',
    '「かけたが」引出转折，「仕事中だったので」说明只发照片的原因。「これ、私が撮ったのよ」是母亲的原话，「と」标出引用内容。',
    '「額を選ぶのに」说明把时间花在哪件事上。后句「壁に」表示悬挂的位置，「掛けると」引出挂上照片后心境发生的变化。',
  ],
  'radio@1': [
    '「風邪を引く」整体表示感冒，变成「引いて」后接「しまった」表达意外和遗憾。「ので」引出原因，「休むことにした」表示自己做了决定。',
    '「その代わりに」承接上文暂停朗读。「聞くようになった」写习惯的变化，「調べないようにしている」写刻意坚持的做法。',
    '「天気の話しか」与「分からなかった」呼应，表示起初只听得懂天气。「理解できる」是能力表达，接「ようになった」表示现在能做到了。',
    '「聞けば聞くほど」表示听得越多，发现越多。「表情がある」是「気づく」的内容，用「と」连接。后句「声に出して」说明模仿的方式。',
  ],
  'cup@1': [
    '「である」作书面判断。「縁が欠けている」说的是碗沿的破损，「が」引出转折。「温かい気がする」表达个人感受。',
    '「出すため」说明写介绍的目的。老师的话里，「説明に」标出不足之处所在，「具体性が欠けている」指内容不够具体。',
    '「書きかけて」表示才写了一部分，「手を止めた」表示停笔。「昔、祖父が集めた」修饰「小さな石」，数量由「三つ」补充。',
    '「海へ行くたびに」指每次去海边，后面说明重复发生的事。「そこから」指前面引号里的那句话，「書き始めた」表示开始写。',
  ],
  'pack-bakery@1': [
    '「閉店前に売れ残った」整体修饰「パン」，这是「使っていた」的宾语。「ところが」引出意外变化，夏天点汤的人少了。',
    '「そこで」承接上段的问题。「夕方に…予約できる」修饰「仕組み」。「選べないが」先说限制，后半句再给出价格上的好处。',
    '「初めは」和「今では」对比购买动机。「自分なら選ばなかった」修饰「味」。「からだ」回头解释为什么期待打开盒子。',
    '「店主によると」和「ないそうだ」一起转述店主的话。「形の悪い」修饰「野菜」，「活用したいという」转述接下来的打算。',
  ],
  'pack-shelf@1': [
    '主干是「棚がある」。前面的「一冊置くと、別の一冊を持ち帰れる」说明书架的使用规则。「誰でも」表示不限制使用者。',
    '「ところが」引出实际情况与预期的反差。「持ち帰ってもいいのか」是人们犹豫的问题，句末「のだ」解释书没怎么换的原因。',
    '「次の読者へ」后面的「と書いた」说明卡片上的文字。「本を置く人に」指出动作执行者，站员请他们介绍喜欢的段落。',
    '「毎週のように」表示频率接近每周。「紹介文に引かれて」说明动机，「普段なら手に取らない」修饰「詩集」。',
  ],
}
export function guide(article, p, start = 0, end = article.snapshot.paragraphs[p].length) {
  const { articleId, articleVersion } = article.snapshot
  const structure =
    article.structures?.[p] ?? article.rows?.[p]?.structure ?? notes[articleId + '@' + articleVersion]?.[p]
  // Keep the detail panel stable when a grammar hit has several markers or
  // appears in both the lexical and grammar indexes. The first occurrence is
  // the canonical anchor, while the overlap test still uses every marker.
  const points = hints(article)
    .filter((h) => h.expanded.some((x) => x.p === p && x.start < end && x.end > start))
    .sort((a, b) => a.expanded[0].start - b.expanded[0].start)
    .filter((hit, i, all) =>
      all.findIndex((other) =>
        other.target?.usageId === hit.target?.usageId &&
        other.expanded?.[0]?.p === hit.expanded?.[0]?.p &&
        other.expanded?.[0]?.start === hit.expanded?.[0]?.start &&
        other.expanded?.[0]?.end === hit.expanded?.[0]?.end,
      ) === i,
    )
  return { structure, points, translation: article.translations?.[p] }
}

const differences = [
  [['D1', 'D2'], '先看「そう」前面。普通形「続く」转述听来的话，连用形「降り」描述眼前迹象。'],
  [
    ['E1', 'E2', 'E3'],
    '「できるようになる」强调获得能力，「聞くようになる」表示习惯变化。「ようにする」强调自己有意这样做。',
  ],
  [
    ['A1', 'A2', 'A4'],
    '「名词がある」表示存在。「ある＋名词」表示不确指的某个对象。「动词过去形＋ことがある」表示经历。',
  ],
  [
    ['B1', 'B2', 'B3'],
    '内部或范围之内常读なか，整个时间或空间常读じゅう，活动正在进行常读ちゅう。具体读法要结合固定搭配。',
  ],
  [
    ['C1', 'C2', 'C3', 'C4'],
    '看「を」前面的对象。写真、電話、時間、眼鏡分别提示悬挂、打电话、花时间、戴眼镜。',
  ],
  [['C5', 'C7'], '看「が」前面的主语。具体性不足是抽象的缺少，碗沿缺了一块是实体破损。'],
  [
    ['F2', 'F3'],
    '「てしまう」可以写动作彻底完成，也可以带出意外或遗憾。两层意思可能同时存在，结合上下文判断侧重点。',
  ],
  [['H2', 'H3'], '「ところが」引出与预期相反的情况。「そこで」承接刚才的问题，引出接下来采取的行动。'],
]
export function contrast(id) {
  const pair = differences.find(([ids]) => ids.includes(id))
  return pair && { explanation: pair[1], entries: pair[0].map(usage) }
}

// Route explicit sentence selections before ranking lexical matches.
// Saved anchors still replay through their original resolver.
export function readingSelection(article, p, start, end) {
  const { articleId, articleVersion, paragraphs } = article.snapshot
  const text = paragraphs[p]
  if (typeof text !== 'string') throw Error('paragraph out of range')
  // DOM selection offsets are UTF-16 offsets. Clamp stale offsets from a
  // restored selection so a theme/layout reflow cannot create an invalid
  // anchor or make the next selection jump to another paragraph.
  start = Math.max(0, Math.min(text.length, Number.isFinite(start) ? start : 0))
  end = Math.max(start, Math.min(text.length, Number.isFinite(end) ? end : start))
  // A drag may start/end between the two UTF-16 halves of one glyph.
  if (start < end) {
    if (/[\uDC00-\uDFFF]/u.test(text[start])) start--
    if (/[\uD800-\uDBFF]/u.test(text[end - 1])) end++
  }
  const quote = text.slice(start, end)
  const full = start === 0 && end === text.length
  const boundary = start === 0 || /[。！？]/u.test(text[start - 1])
  const terminal = /[。！？]$/u.test(quote) || end === text.length || /[。！？]/u.test(text[end])
  if (!full && !(boundary && terminal && quote.length >= 6)) {
    const result = inspect(article, p, start, end)
    const hits = nearby(article, p, start, end)
    const exact = hits.find((h) => h.span.start === start && h.span.end === end)
    // An explicitly selected word wins over a wider construction. Preserve the latter as a choice.
    if (exact && result.target && !result.expanded.some((s) => s.start === start && s.end === end))
      return contextNote(exact, result.raw)
    if (!result.target && !result.gloss && result.status !== 'ambiguous') {
      const hit =
        exact ??
        hits.find(
          (h) =>
            h.span.start <= start &&
            h.span.end >= end &&
            (h.card.kind !== '语法' || !article.rows || end - start >= 2 || h.span.end - h.span.start <= 6),
        )
      if (hit) return contextNote(hit, result.raw)
    }
    if (!result.target && !result.gloss && !article.rows && exact && result.status === 'ambiguous')
      return { ...contextNote(exact, result.raw), status: 'ambiguous', candidates: result.candidates }
    if (result.target || result.gloss || result.status !== 'ambiguous') return result
    const row = article.rows?.[p]
    const matches = row?.words.filter(
      (w) => w.entry && w.start - row.start === start && w.end - row.start === end && w.text === quote,
    )
    if (matches?.length !== 1) return result
    const gloss = matches[0].entry
    return { ...result, gloss, headReading: gloss.lemma === gloss.text ? gloss.reading : null }
  }
  const raw = [{ p, start, end, quote }]
  const anchor = { articleId, articleVersion, raw, expanded: raw }
  validateAnchor(anchor, article.snapshot)
  return { ...anchor, paragraphGuide: true, status: 'reading', candidates: [] }
}

const normalize = (text) =>
  (text ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
let index
function buildIndex() {
  const result = []
  for (const article of library) {
    if (!article.rows) continue
    for (const [p, row] of article.rows.entries()) {
      for (const w of row.words) {
        if (!w.entry) continue
        const { lemma, reading, meaning } = w.entry
        const start = w.start - row.start,
          end = w.end - row.start
        const range = { p, start, end, quote: w.text }
        const { articleId, articleVersion } = article.snapshot
        const anchor = { articleId, articleVersion, raw: [range], expanded: [range] }
        validateAnchor(anchor, article.snapshot)
        result.push({
          anchor,
          title: article.title,
          entry: w.entry,
          terms: [lemma, w.text, reading, meaning].map(normalize),
        })
      }
    }
  }
  return result
}
export function searchGloss(query) {
  const key = normalize(query)
  if (!key) return []
  index ??= buildIndex()
  const exact = [],
    prefix = [],
    other = []
  for (const item of index) {
    if (item.terms.includes(key)) exact.push(item)
    else if (item.terms.some((t) => t.startsWith(key))) prefix.push(item)
    else if (item.terms.some((t) => t.includes(key))) other.push(item)
  }
  return [...exact, ...prefix, ...other]
}

// Keep the original query separate from the chosen explanation. A click inside
// a compound may have a lexical, construction and sentence interpretation.
export function readingLayers(article, raw) {
  const { p, start, end } = raw
  const text = article.snapshot.paragraphs[p]
  const span = { ...raw, quote: text.slice(start, end) }
  const base = { articleId: article.snapshot.articleId, articleVersion: article.snapshot.articleVersion }
  validateAnchor({ ...base, raw: [span], expanded: [span] }, article.snapshot)
  const hits = nearby(article, p, start, end).filter((x) => x.span.start <= start && x.span.end >= end)
  const choices = []
  const seen = new Set()
  const addChoice = (label, result) => {
    const first = result?.raw?.[0] ?? result?.expanded?.[0]
    const key = [label, result?.target?.usageId ?? '', first?.p, first?.start, first?.end].join('|')
    if (seen.has(key)) return
    seen.add(key)
    choices.push({ label, result })
  }
  for (const h of hits) {
    const kind = h.card.kind === '词汇' ? '单词' : h.card.kind === '搭配' ? '词组' : h.card.kind
    addChoice(kind + ' · ' + h.span.quote, contextNote(h, [span]))
  }
  for (const h of hints(article)) {
    const parts = h.markers?.length ? h.markers : h.expanded
    if (!parts.some((s) => s.p === p && s.start < end && s.end > start)) continue
    const label = usage(h.target.usageId).lemma
    addChoice((h.candidates[0].pos || '用法') + ' · ' + label, h)
  }
  const line = article.labels ? { p, start: 0, end: text.length, quote: text } : { p, ...sentenceAround(text, start, end) }
  addChoice(article.labels ? '整行' : '原句', {
      ...base,
      raw: [line],
      expanded: [line],
      ...(article.labels && { syntaxPage: Math.max(0, sentenceRanges(text).findIndex(s => s.end > start)) }),
      paragraphGuide: true,
      status: 'reading',
      candidates: [],
  })
  if (line.start || line.end !== text.length)
    addChoice('整段', readingSelection(article, p, 0, text.length))
  return choices
}
