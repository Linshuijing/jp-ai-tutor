// Coordinates are absolute in one immutable paragraph, including table tabs.
const pairs = new Map([
  ['「', '」'],
  ['『', '』'],
  ['（', '）'],
  ['(', ')'],
  ['【', '】'],
  ['〈', '〉'],
  ['“', '”'],
])
const span = (text, start, end) => ({ start, end, quote: text.slice(start, end) })
const stops = /[。！？!?]/u
export function sentenceRanges(text) {
  const ranges = [],
    stack = []
  let start = 0
  const flush = (end) => {
    if (end > start) ranges.push(span(text, start, end))
    start = end
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\t' || c === '\n') {
      flush(i)
      start = i + 1
      stack.length = 0
      continue
    }
    if (pairs.has(c)) stack.push(pairs.get(c))
    else if (c === stack.at(-1)) stack.pop()
    if (!stack.length && stops.test(c) && !stops.test(text[i + 1])) flush(i + 1)
  }
  flush(text.length)
  return ranges
}

export function sentenceAround(text, start, end) {
  const selected = sentenceRanges(text).filter((s) => s.end > start && s.start < end)
  if (!selected.length) return span(text, start, end)
  return span(text, Math.min(start, selected[0].start), Math.max(end, selected.at(-1).end))
}

export function checkTokens(payload, snapshot, p) {
  const { articleId, articleVersion, paragraphs } = snapshot
  if (
    payload?.articleId !== articleId ||
    payload.articleVersion !== articleVersion ||
    payload.p !== p ||
    !Array.isArray(payload.tokens)
  )
    return false
  const text = paragraphs[p]
  if (typeof text !== 'string') return false
  let end = 0
  for (const t of payload.tokens) {
    if (
      !t ||
      t.start !== end ||
      !Number.isInteger(t.end) ||
      t.end <= end ||
      t.end > text.length ||
      text.slice(end, t.end) !== t.quote ||
      /[\uD800-\uDBFF]$/u.test(t.quote) ||
      [t.base, t.pos, t.form, t.kana, t.detail].some((x) => typeof x !== 'string')
    )
      return false
    end = t.end
  }
  return end === text.length
}

const roles = {
  は: ['话题', '先看句尾对这个话题说了什么，也可能表示对比。'],
  も: ['追加', '与其他对象并列，有时强调程度。'],
  が: ['主语候选', '找出后面的动作、状态或能力表达。'],
  を: ['对象 / 路径', '和后面的动词一起读，移动动词前也可能表示经过的地方。'],
  へ: ['方向', '看动作朝哪里进行。'],
  に: ['对象 / 落点', '联系谓语，判断时间、对象、地点或变化的结果。'],
  で: ['场所 / 方式', '看动作发生在哪里、用什么手段，或由什么引起。'],
  から: ['起点', '从哪里、从何时或由谁开始。'],
  まで: ['终点', '标出范围的终点或极限。'],
  より: ['比较 / 起点', '留意比较的基准或时间起点。'],
  と: ['并列 / 引用', '可连接并列对象，也可以引出言说或思考的内容。'],
  という: ['引用 / 修饰', '前面说明后面名称或内容所指的对象。'],
  について: ['范围', '指出谈论的对象。'],
  に対して: ['对象 / 对比', '指出针对的对象，或把两方面放在一起对照。'],
  において: ['范围', '限定发生的场合、地点或领域。'],
  として: ['身份 / 立场', '从什么身份、资格或角度出发。'],
  の: ['修饰', '前面的内容限定后面的名词。'],
}
const links = {
  ので: ['原因', '前面是理由，后面是结果或做法。'],
  から: ['原因', '前项给出理由，后项承接判断或行动。'],
  けれども: ['转折', '留意后项与预期的差别。'],
  けれど: ['转折', '前项作铺垫，重点往往在后面。'],
  が: ['转折 / 铺垫', '这里的「が」接在谓语后，留意后项的转折或补充。'],
  けど: ['转折 / 铺垫', '后面可能转入不同的判断。'],
  ものの: ['让步', '承认前项后，再说明实际情况。'],
  のに: ['转折', '后项往往出乎预料。'],
  ても: ['让步', '即使前项成立，后项仍然成立。'],
  ば: ['条件', '先读假设，再找结果。'],
  なら: ['条件', '把前项作为判断的前提。'],
  たら: ['条件 / 先后', '前项成立或完成后，后项才出现。'],
  だら: ['条件 / 先后', '前项成立或完成后，后项才出现。'],
  と: ['条件 / 先后', '前项成立或发生后，观察随之出现的情况。'],
  ながら: ['同时 / 让步', '找出并行的两个动作，或相反的判断。'],
  し: ['列举', '列举并列情况或多个理由。'],
  て: ['衔接', '连接前后动作、状态或原因。'],
  で: ['衔接', '连接前后动作、状态或原因。'],
}
const info = (role = '', note = '') => ({ role, note })
const contentVerb = (t) => t && ['動詞', '形容詞'].includes(t.pos)
const predicate = (t) => contentVerb(t) || t?.pos === '助動詞'
const isNoun = (t) => t?.pos === '名詞'
const isAux = (t) => t?.pos === '助動詞' || (contentVerb(t) && /非自立|接尾/.test(t.detail))
const nominal = (t) =>
  isNoun(t) && /^(?:こと|もの|の|ところ|ため|わけ|よう|はず|つもり|とき|時|場合|うち|前|後)$/u.test(t.quote)
const endParticle = (t) =>
  t?.pos === '助詞' && (/終助詞/.test(t.detail) || /^(?:か|ね|よ|な|ぞ|わ|の)$/u.test(t.quote))
const isPunct = (t) => t?.pos === '記号' && /^[。、！？!?，.,：:；;・\s]+$/u.test(t.quote)
const linking = (ts, i) => {
  const t = ts[i],
    next = ts[i + 1]
  if (/^(て|で)$/u.test(t.quote) && isAux(next)) return
  if (t.detail === '接続助詞' || (t.form === '仮定形' && ['なら', 'たら', 'だら'].includes(t.quote)))
    return links[t.quote]
}
function tailReason(tokens) {
  const parts = []
  if (tokens.some((t) => t.pos === '助動詞' && /^(せる|させる)$/u.test(t.base))) parts.push('使役')
  if (tokens.some((t) => t.pos === '助動詞' && /^(れる|られる)$/u.test(t.base)))
    parts.push('可能、被动、自发或尊敬，须看主语')
  if (tokens.some((t) => /^(ない|ぬ|ん)$/u.test(t.base) && t.pos === '助動詞')) parts.push('否定')
  if (tokens.some((t) => t.base === 'た' && t.pos === '助動詞')) parts.push('过去或完成')
  if (tokens.some((t) => /^(です|ます)$/u.test(t.base) && t.pos === '助動詞')) parts.push('礼貌体')
  if (tokens.at(-1)?.quote === 'か') parts.push('疑问')
  if (tokens.some((t, i) => t.base === 'いる' && ['て', 'で'].includes(tokens[i - 1]?.quote)))
    parts.push('动作持续或结果状态')
  return parts.length ? '从句尾看' + parts.join('、') + '。' : '从这里往前找动作、状态或判断对应的对象。'
}

// Quote interiors are a single unit for the outer clause. Their particles
// must never become the subject or predicate of the surrounding sentence.
function foldQuotes(text, tokens) {
  const out = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!pairs.has(t.quote)) {
      out.push(t)
      continue
    }
    const stack = [pairs.get(t.quote)]
    let j = i + 1
    for (; j < tokens.length; j++) {
      const c = tokens[j].quote
      if (pairs.has(c)) stack.push(pairs.get(c))
      else if (stack.at(-1) === c) stack.pop()
      if (!stack.length) break
    }
    if (stack.length) {
      out.push(t)
      continue
    }
    out.push({
      ...span(text, t.start, tokens[j].end),
      pos: '引用',
      detail: /[「『“]/u.test(t.quote) ? '引文' : '括注',
    })
    i = j
  }
  return out
}
function analyze(text, range, tokens) {
  const ts = foldQuotes(
    text,
    tokens.filter((t) => t.start >= range.start && t.end <= range.end),
  )
  const parts = [],
    relations = []
  let begin = 0
  const close = (end, role, note, marker) => {
    if (end <= begin) return
    const first = ts[begin],
      last = ts[end - 1]
    const part = { ...span(text, first.start, last.end), ...info(role, note) }
    if (marker) part.marker = span(text, marker.start, marker.end)
    parts.push(part)
    begin = end
    return part
  }
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i],
      prev = ts[i - 1],
      next = ts[i + 1]
    if (isPunct(t)) {
      close(i)
      close(i + 1)
      continue
    }
    if (t.pos === '引用') {
      close(i)
      if (next?.quote === 'と') {
        close(i + 2, '引用', '「と」把引文交给后面的言说、想法或判断。', next)
        i++
      } else if (next?.pos !== '助詞')
        close(
          i + 1,
          t.detail,
          t.detail === '引文' ? '先把引号里的内容作为整体。' : '先跳过补充说明，读完主句再回看。',
        )
      continue
    }
    if (t.pos === '接続詞') {
      close(i)
      close(i + 1, '衔接', '联系前一句，观察话题或逻辑怎样变化。', t)
      continue
    }
    if (t.pos === '副詞' || t.pos === '連体詞') {
      close(i)
      close(
        i + 1,
        t.pos === '副詞' ? '状语' : '修饰',
        t.pos === '副詞' ? '看它对动作或程度作了什么限定。' : '限定后面的名词。',
      )
      continue
    }
    if (
      t.quote === 'ば' &&
      t.detail === '接続助詞' &&
      next?.base === prev?.base &&
      ts[i + 2]?.quote === 'ほど'
    ) {
      close(i + 3, '比例变化', '「ば…ほど」把前后两项的变化程度联系在一起。', t)
      i += 2
      continue
    }
    if (
      /^(?:た|だ)$/u.test(t.quote) &&
      next?.quote === 'こと' &&
      ts[i + 2]?.quote === 'が' &&
      ts[i + 3]?.base === 'ある'
    ) {
      i += 3
      continue
    }
    if (
      t.quote === 'に' &&
      /(?:時|分|日|年|月|曜日|朝|晩|週末|午前|午後|ころ|頃)$/u.test(prev?.quote ?? '') &&
      prev?.pos === '名詞'
    ) {
      close(i + 1, '时间', '标明动作或变化发生的时间。', t)
      continue
    }
    if (t.quote === 'ため' && next?.quote === 'に') {
      close(i + 2, '目的 / 原因', '看前项是主动要达成的目标，还是已经发生的原因。', t)
      i++
      continue
    }
    if (/^(?:て|で)$/u.test(t.quote) && t.detail === '接続助詞' && next?.quote === 'も') {
      close(i + 2, ...links['ても'], { start: t.start, end: next.end })
      i++
      continue
    }
    if (t.quote === 'と' && /^(う|まい)$/u.test(prev?.quote) && next?.base === 'する') continue
    if (t.quote === 'に' && /^(よう|こと)$/u.test(prev?.quote) && /^(なる|する)$/u.test(next?.base)) continue
    if (t.quote === 'かも' && next?.quote === 'しれ') continue
    const link = linking(ts, i)
    if (link) {
      close(i + 1, ...link, t)
      continue
    }
    if (t.pos === '助詞') {
      if (endParticle(t) && (!next || isPunct(next))) continue
      if (/^(て|で)$/u.test(t.quote) && isAux(next)) continue
      if (
        /^(に|で|へ|と|から|まで|を|が)$/u.test(t.quote) &&
        next?.pos === '助詞' &&
        /^[はも]$/u.test(next.quote)
      )
        continue
      if (
        t.quote === 'と' &&
        (predicate(prev) || /^(思う|言う|述べる|考える|感じる|答える)$/u.test(next?.base))
      )
        close(i + 1, '引用', '前面的判断是后面言说或思考的内容。', t)
      else if (t.quote === 'に' && prev?.detail === '形容動詞語幹')
        close(i + 1, '状语', '形容动词用「に」修饰动作。', t)
      else if (t.quote === 'ほど' && parts.at(-1)?.marker?.quote === 'ば')
        close(i + 1, '程度', '结合前面的「ば」判断变化的程度。', t)
      else close(i + 1, ...(roles[t.quote] ?? ['助词', '结合前后文判断限定、连接或语气。']), t)
      continue
    }
    if (
      contentVerb(t) &&
      !isAux(t) &&
      !['かも', 'に', 'と'].includes(prev?.quote) &&
      i > begin &&
      !(prev?.detail === 'サ変接続' && t.base === 'する') &&
      prev?.form !== '連用形'
    )
      close(i)
    if (
      predicate(t) &&
      isNoun(next) &&
      !['接尾', '特殊'].includes(next.detail) &&
      /基本形|連体|体言接続/u.test(t.form) &&
      !/^(そう|らしい)$/u.test(next.quote)
    ) {
      let j = i + 1
      while (isNoun(ts[j + 1]) && ts[j + 1].detail !== '非自立') j++
      const noun = span(text, next.start, ts[j].end)
      const nominalized = nominal(next)
      const timing = nominalized && /^(とき|時)$/u.test(next.quote)
      const kind = timing ? '时间' : nominalized ? '接续' : '修饰'
      const tail = close(
        i + 1,
        kind,
        timing
          ? '和「' + next.quote + '」一起读，前面的动作或状态限定后面事情发生的时间。'
          : nominalized
            ? '和「' + next.quote + '」一起读，把前项接入后面的结构。'
            : '这个谓语限定紧随其后的「' + noun.quote + '」。',
      )
      if (tail) relations.push({ from: tail, to: noun, kind })
    }
  }
  close(ts.length)
  // Read combination endings together. Keep each original span available for
  // a click, but don't call just しれない or だ the sentence's assertion.
  const tail = parts.findLast(
    (part) => !/^[。、！？!?，.,：:；;・\s]+$/u.test(part.quote) && part.role !== '括注',
  )
  const unit = tail ? ts.filter((t) => t.start >= tail.start && t.end <= tail.end) : []
  if (tail && !tail.role && unit.some(predicate)) {
    Object.assign(tail, info('句尾谓语', tailReason(unit)))
  }
  let main = tail?.role === '句尾谓语' ? tail : null
  if (main) {
    let j = parts.indexOf(tail)
    while (
      j > 0 &&
      parts[j - 1].role === '接续' &&
      /^(?:ように|ことに|わけ|はず|つもり|の(?:だ|で|か)|ところ)/u.test(parts[j].quote)
    )
      j--
    main = span(text, parts[j].start, tail.end)
    const q = main.quote
    const point = /かもしれ/.test(q)
      ? '「かもしれない」保留可能性。'
      : /はず/.test(q)
        ? '「はず」表示根据事实作出的预期。'
        : /ようにな/.test(q)
          ? '「ようになる」关注状态或能力的变化。'
          : /ようにし/.test(q)
            ? '「ようにする」强调有意的做法。'
            : /ことにし/.test(q)
              ? '「ことにする」表示作出决定。'
              : /ことにな/.test(q)
                ? '「ことになる」关注安排或结果。'
                : /[ただ]ことがあ/.test(q)
                  ? '「たことがある」提示过去的经历。'
                  : null
    if (point) tail.note = point
    main.note = tail.note
  }
  const topic = parts.findLast((part) => part.role === '话题')
  // A later が inside a quotation or a relative clause isn't necessarily
  // the main subject. Stop at a subordinate predicate instead of joining it.
  let subject
  for (let i = parts.indexOf(tail) - 1; i >= 0; i--) {
    const part = parts[i]
    if (part.role === '主语候选') {
      subject = part
      break
    }
    if (
      ['接续', '转折 / 铺垫', '原因', '条件', '引用', '话题'].includes(part.role) ||
      relations.some((r) => r.from === part)
    )
      break
  }
  return { ...range, parts, relations, main, topic, subject }
}

export function structureOf(text, raw, tokens) {
  const ranges = sentenceRanges(text).filter((s) => s.start < raw.end && s.end > raw.start)
  return ranges.map((range) => analyze(text, range, tokens))
}
