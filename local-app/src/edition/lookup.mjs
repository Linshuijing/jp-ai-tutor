import { sentenceAround } from './sentence-structure.mjs'
import packs from './packs.json' with { type: 'json' }
import { compilePacks, annotatedHit } from './packs.mjs'
import { createPipeline } from '../../prototypes/r3/integration/pipeline.mjs'
import { analyze } from '../../prototypes/r3/reading/resolve.mjs'
import { bindUsage, registry } from '../../prototypes/r3/knowledge/registry.mjs'
import { validateAnchor } from '../../prototypes/r2/contracts/validate.mjs'
import { articles } from './articles.mjs'
import sample from '../n2/sample.json' with { type: 'json' }

const names = [
  '运动与规则',
  '公司通知',
  '眼前的目标',
  '咖啡店明信片',
  '日记',
  '个性',
  '口语与书面语',
  '旅行的变化',
  '图书馆 A',
  '图书馆 B',
  '设计与感动',
  '酒店自助餐',
]
export const library = [
  ...articles,
  ...Object.keys(sample.materials)
    .sort()
    .map((key, i) => {
      const rows = sample.materials[key]
      return {
        title: 'N2 · ' + key,
        zh: names[i],
        rows,
        translations: rows.map((s) => s.zh),
        snapshot: {
          articleId: 'n2-' + key,
          articleVersion: 'sample-1',
          materialFamilyId: 'n2-' + key.replace(/[AB]$/, ''),
          paragraphs: rows.map((s) => s.text),
          rights: { uses: [], basis: null },
        },
      }
    }),
]
const { books, additions } = compilePacks(packs, library, registry)
library.push(...books)
import questionNotes from '../n2/question-notes.json' with { type: 'json' }
const originalNotes = {
  'pack-bakery': [
    [
      '店主为什么想出预订制度？',
      '因为早晨的客人增多了。',
      '因为农户提出了请求。',
      '因为到了夏天，以前的方法很难用完面包。',
      '因为想减少面包种类。',
      '「考えたのはなぜか」用の将前面的行为名词化，询问原因。',
    ],
    [
      '现在作者为什么期待打开盒子？',
      '因为能尝到和平时不同的味道。',
      '因为只选喜欢的面包就好。',
      '因为盒子里还有蔬菜。',
      '因为可以做第二天的汤。',
      '「箱を開けるの」作「楽しみにしている」的宾语，整段修饰理由。',
    ],
  ],
  'pack-shelf': [
    [
      '起初书的交换为什么没有进展？',
      '因为书的数量有限。',
      '因为不知道能不能把书带回家。',
      '因为需要站员许可。',
      '因为只有诗集。',
      '「交換が進まなかった」是过去否定，「のはなぜか」询问原因。',
    ],
    [
      '促使作者把诗集带回家的契机是什么？',
      '电车晚点。',
      '站员的推荐。',
      '诗人的名字。',
      '卡片上写的介绍。',
      '「詩集を持ち帰る」修饰「きっかけ」，指引发行为的契机。',
    ],
  ],
}
const pages = new Map()
for (const a of library) {
  const { articleId, articleVersion, materialFamilyId } = a.snapshot
  const items = a.rows
    ? (sample.questions ?? []).filter((q) => 'n2-' + q.group === materialFamilyId)
    : a.questions
  if (!items?.length) continue
  const paragraphs = [],
    translations = [],
    labels = [],
    structures = []
  items.forEach((q, i) => {
    const gloss = a.rows ? questionNotes[q.n] : originalNotes[articleId]?.[i]
    if (!gloss || gloss.length !== q.options.length + 2) throw Error('题目注解不完整 ' + articleId)
    ;[q.stem, ...q.options].forEach((t, j) => {
      paragraphs.push(t)
      translations.push(gloss[j])
      labels.push('第 ' + (q.n ?? i + 1) + ' 题 · ' + (j ? '选项 ' + j : '题干'))
      structures.push(j ? '' : gloss.at(-1))
    })
  })
  const page = {
    parentId: articleId,
    labels,
    structures,
    title: a.title + ' · 题目',
    zh: a.zh,
    translations,
    snapshot: {
      articleId: articleId + '-questions',
      articleVersion: articleVersion + '-q1',
      materialFamilyId,
      paragraphs,
      rights: { uses: [], basis: null },
    },
  }
  pages.set(page.snapshot.articleId, page)
}
export const questionPages = [...pages.values()]
import { archive } from './jlpt.mjs'
export const book = (id) => archive.get(id) ?? pages.get(id) ?? library.find((a) => a.snapshot.articleId === id)
export const locationLabel = (article, p) => article.labels?.[p] ?? article.layout?.[p]?.label ?? '第 ' + (p + 1) + ' 段'
export const entries = [...registry, ...additions]
export const usage = (id) => entries.find((u) => u.target.usageId === id)
export const family = (id) => id[0]
export const groups = {
  A: 'ある',
  B: '中',
  C: 'かける',
  D: 'そうだ',
  E: 'ように',
  F: '搭配与补助',
  G: 'ば…ほど',
  H: '篇章词汇',
}
export const ref = (a) => ({
  articleId: a.articleId,
  articleVersion: a.articleVersion,
  raw: a.raw,
  expanded: a.expanded,
})
// A live selection without an accepted expansion still has an exact location.
// Only project live selections here. Stored anchors still require both ranges.
export function selectionAnchor(selection) {
  const anchor = ref({ ...selection, expanded: selection.expanded ?? selection.raw })
  return validateAnchor(anchor, book(anchor.articleId).snapshot)
}
export const newResolver = () => createPipeline({ analyze, bindUsage })
const resolve = newResolver()
export function inspect(article, p, start, end) {
  const snapshot = article.snapshot
  const raw = [{ p, start, end, quote: snapshot.paragraphs[p].slice(start, end) }]
  const mark = annotatedHit(article, raw[0])
  if (mark) return mark
  const result = resolve({ snapshot, raw })
  // Imported words are local context notes only. Never derive a target from a title.
  const line = article.rows?.[p]
  if (result.status === 'refused' && !result.candidates.length && line) {
    const words = line.words.filter(
      (w) => w.entry && w.start - line.start < end && w.end - line.start > start,
    )
    if (words.length === 1) {
      const w = words[0]
      const expanded = [{ p, start: w.start - line.start, end: w.end - line.start, quote: w.text }]
      validateAnchor(ref({ ...result, expanded }), snapshot)
      const { text, lemma, pos, reading } = w.entry
      // The imported reading describes the surface, not necessarily the headword.
      const headReading =
        text === lemma
          ? reading
          : pos === '形容动词' && text === lemma + 'な' && reading?.endsWith('な')
            ? reading.slice(0, -1)
            : null
      return { ...result, expanded, gloss: w.entry, headReading }
    }
  }
  return result
}
export function confirm(anchor) {
  const a = book(anchor.articleId)
  if (!a || anchor.raw.length !== 1) throw Error('来源不可用')
  validateAnchor(ref(anchor), a.snapshot)
  const { p, start, end } = anchor.raw[0]
  return inspect(a, p, start, end)
}

export function context(result) {
  const { p, start, end } = result.raw[0],
    text = book(result.articleId).snapshot.paragraphs[p]
  const line=sentenceAround(text,start,end)
  return { text:line.quote, offset:line.start }
}

// Discover clickable spans from the actual resolver. Never consult exercise labels.
const byArticle = new Map()
export function hints(article) {
  // Do not run the sample parser on every character of a full paper. Resolve explicit selections only.
  if (article.jlpt) return []
  if (byArticle.has(article)) return byArticle.get(article)
  const hits = new Map()
  article.snapshot.paragraphs.forEach((t, p) => {
    let i = 0
    for (const ch of t) {
      if (!/[\s。、！？「」]/u.test(ch)) {
        const result = inspect(article, p, i, i + ch.length)
        if (result.status === 'matched') {
          const key = JSON.stringify([result.target.usageId, result.expanded])
          if (!hits.has(key)) hits.set(key, result)
        }
      }
      i += ch.length
    }
  })
  const list = [...hits.values()]
  byArticle.set(article, list)
  return list
}
export const examples = [...articles, ...books].flatMap(hints)
export function example(id) {
  return examples.find((x) => x.target.usageId === id)
}
export const anchorKey = (a) =>
  JSON.stringify([a.articleId, a.articleVersion, a.expanded.map((x) => [x.p, x.start, x.end])])
