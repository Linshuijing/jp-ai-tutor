import { grammarForms } from './inflections.mjs'

// These are teaching cues, not dictionary senses. Keys are exact token sequences
// (including the particle) ending in the last predicate's dictionary form.
const phrases = new Map()
for (const [forms, meaning] of [
  ['風邪を引く 風邪をひく', '感冒'],
  ['身につける 身に付ける', '掌握、本领学到手，也可指穿戴。要看对象。'],
  ['身につく 身に付く', '学会、成为自己的本领'],
  ['気をつける 気を付ける', '注意、当心'],
  ['気にする', '在意、介意'], ['気になる', '挂心、在意'], ['気がする', '觉得、似乎'],
  ['気がつく 気が付く', '注意到、察觉'], ['気に入る', '喜欢、中意'],
  ['興味を持つ 興味をもつ', '感兴趣'], ['関心を持つ 関心をもつ', '关心、关注'],
  ['影響を与える', '对……产生影响'], ['影響を受ける', '受到影响'],
  ['時間がかかる 時間が掛かる', '需要时间'], ['時間をかける 時間を掛ける', '花时间去做'],
  ['電話をかける 電話を掛ける', '打电话'], ['眼鏡をかける メガネをかける', '戴眼镜'],
  ['声をかける 声を掛ける', '搭话、打招呼'], ['迷惑をかける 迷惑を掛ける', '给人添麻烦'],
  ['手に入れる', '得到、弄到手'], ['手に入る', '可以得到'], ['手を抜く', '做事偷工减料、敷衍'],
  ['目を向ける', '将目光投向、关注'], ['目にする', '看见'], ['目に見える', '看得见、显而易见'],
  ['耳を傾ける', '侧耳倾听'], ['耳にする', '听到'], ['足を運ぶ', '特意前往'],
  ['力を入れる', '用力、着力于'], ['力を発揮する', '发挥实力'],
  ['役に立つ', '有用、派上用场'], ['役割を果たす', '发挥作用、履行职责'],
  ['間に合う', '来得及、赶得上'], ['記憶に残る', '留在记忆里'],
  ['経験を積む', '积累经验'], ['目標を立てる', '制定目标'], ['計画を立てる', '制订计划'],
  ['注意を払う', '留心、关注'], ['自信を持つ', '有自信'], ['印象を与える', '给人留下印象'],
  ['関係を築く', '建立关系'], ['写真を撮る', '拍照'], ['責任を持つ', '负起责任'],
  ['努力をする', '付出努力'], ['大切にする', '珍惜、重视'], ['大事にする', '珍惜、爱护'],
  ['明らかにする', '弄清楚、阐明'], ['明らかになる', '变得明确、水落石出'],
  ['意味がある', '有意义'], ['価値がある', '有价值'], ['必要がある', '有必要'],
  ['世話になる', '受照顾、承蒙关照'], ['社会に出る', '走上社会'],
]) {
  const [title, ...aliases] = forms.split(' ')
  for (const key of [title, ...aliases]) phrases.set(key, { title, meaning })
}

export const auxiliaries = new Map([
  ['いる', '动作正在进行、反复发生或结果持续'], ['ある', '有意做某事后留下的状态'],
  ['しまう', '完成，也可能带有意外或遗憾'], ['おく', '预先做或保留某种状态'],
  ['みる', '试着做'], ['くる', '朝说话人方向或持续至今'], ['いく', '离开说话人或向今后发展'],
  ['もらう', '请别人做或接受帮助'], ['もらえる', '能请别人做'],
  ['あげる', '为他人做'], ['くれる', '别人为己方做'], ['くれ', '请求他人做'],
  ['いただく', '承蒙对方做'], ['いただける', '能承蒙对方做'],
  ['くださる', '对方为己方做，ください用于请求'], ['おる', '表示持续的谦逊说法'],
])

const patterns = new Map()
for (const [title, meaning] of [
  ['ようになる', '能力、习惯或状态发生变化'], ['ようにする', '有意识地努力做到'],
  ['ことになる', '事情被决定、结果是'], ['ことにする', '决定做某事'],
  ['ことができる', '可以、能够'], ['たことがある', '曾经有过某种经历'],
  ['なければならない', '必须、不得不'], ['なくてはいけない', '必须做'],
  ['わけではない', '并非如此、并不是说'], ['わけにはいかない', '从情理上不能做'],
  ['かもしれない', '有可能、也许'], ['に違いない', '说话人确信如此'],
  ['に対して', '针对对象或表示对比'], ['について', '关于某个话题'],
  ['によって', '依据、手段、原因或动作主体，需结合上下文'], ['にとって', '从某人的立场来看'],
  ['に関して', '关于、有关'], ['において', '在某场合、领域或时期'],
  ['に応じて', '根据、适应'], ['に比べて', '与……相比'], ['に伴って', '伴随着'],
  ['につれて', '随着……而变化'], ['に従って', '依照、随着'],
  ['に限らず', '不限于'], ['にもかかわらず', '尽管如此仍然……'],
  ['にすぎない', '只不过是'], ['ざるを得ない', '别无选择，只好做'],
  ['一方で', '另一方面'], ['というより', '与其说……不如说'],
  ['とは限らない', '未必如此'], ['としても', '即使假定如此'],
  ['たとたん', '刚一……就……'], ['ことはない', '不必做或不会发生，需结合上下文'],
]) {
  const forms = grammarForms(title)
  for (const surface of forms.length ? forms : [title]) {
    const letter = surface[0]
    if (!patterns.has(letter)) patterns.set(letter, [])
    patterns.get(letter).push({ surface, title: '～' + title, meaning })
  }
}
for (const rows of patterns.values()) rows.sort((a, b) => b.surface.length - a.surface.length)

const piece = (text, start, end) => ({ start, end, quote: text.slice(start, end) })
const boundary = /[。！？!?「」『』（）()\t\r\n]/u
const span = (text, a, b) => piece(text, a.start, b.end)

export function findPatterns(text, tokens, units) {
  const results = new Map()
  function add(category, info, area, markers) {
    if (!info || boundary.test(area.quote)) return
    const key = [category, info.title, area.start, area.end].join('/')
    results.set(key, { ...info, ...area, category, markers })
  }
  function pair(a, b, title, meaning, from = a) {
    add('语法', { title, meaning }, span(text, from, b), [span(text, a, a), span(text, b, b)])
  }
  const ends = new Set(tokens.map((t) => t.end))
  let lastListing = -1
  for (const [i, t] of tokens.entries()) {
    const prev = tokens[i - 1], next = tokens[i + 1]
    for (const pattern of patterns.get(t.quote[0]) ?? []) {
      const end = t.start + pattern.surface.length
      if (!ends.has(end) || !text.startsWith(pattern.surface, t.start)) continue
      if (/^～た/u.test(pattern.title) && !(t.pos === '助動詞' &&
        (t.base === 'た' || (t.quote === 'だ' && prev?.form === '連用タ接続')))) continue
      if (pattern.title === '～なければならない' && t.base !== 'ない') continue
      add('语法', { title: pattern.title, meaning: pattern.meaning }, piece(text, t.start, end))
      break
    }
    if (t.quote === 'そう' && next?.base === 'だ' && t.pos === '名詞') {
      const usage = t.detail === '接尾' ? ['样态', '根据迹象推测，看起来……']
        : t.detail === '特殊' && prev?.form === '基本形' ? ['传闻', '转述听来的消息'] : null
      if (usage) add('语法', { title: '～そうだ（' + usage[0] + '）', meaning: usage[1] }, span(text, t, next))
    }
    if (t.quote === 'ば' && prev?.form === '仮定形' && next?.base === prev.base &&
        next.form === '基本形' && tokens[i + 2]?.quote === 'ほど') {
      pair(t, tokens[i + 2], '～ば～ほど', '前后用同一谓语，越……越……', prev)
    }
    // Bounded matching, no jump across a cell, quote, parenthesis or sentence.
    const enumeration = /^[ただ]り$/u.test(t.quote) && t.detail === '並立助詞'
    if (enumeration && i <= lastListing) continue
    const listing = [span(text, t, t)]
    const negative = ['必ずしも', '決して'].includes(t.quote)
    const also = t.quote === 'だけ' && text.startsWith('だけでなく', t.start) && ends.has(t.start + 5)
    if (!enumeration && !negative && !also) continue
    for (let j = i + 1; j < tokens.length; j++) {
      const last = tokens[j]
      if (last.end - t.start > 38 || boundary.test(last.quote)) break
      if (enumeration && /^[ただ]り$/u.test(last.quote) && last.detail === '並立助詞') {
        listing.push(span(text, last, last))
        lastListing = j
        continue
      }
      if (enumeration && tokens[j - 1].detail === '並立助詞' && last.base === 'する') break
      if (negative && ((last.base === 'ない' && last.pos !== '名詞') ||
          (last.pos === '助動詞' && last.quote === 'ず' && tokens[j - 1].base === '限る'))) {
        const past = last.quote === 'なかっ' && tokens[j + 1]?.base === 'た'
        const end = past ? span(text, last, tokens[j + 1]) : last
        pair(t, end, t.quote + '～ない', t.quote === '決して' ? '决不、绝不' : '未必、不一定')
        break
      }
      if (also && last.start > t.start + 5 && last.quote === 'も' && last.detail === '係助詞') {
        pair(piece(text, t.start, t.start + 5), last, '～だけでなく～も', '不仅……也……')
        break
      }
    }
    if (listing.length > 1)
      add('语法', { title: '～たり～たり', meaning: '列举有代表性的动作或状态' },
        span(text, t, listing.at(-1)), listing)
  }
  for (const [i, u] of units.entries()) {
    const a = units[i - 2], particle = units[i - 1]
    if (u.pos !== '動詞') continue
    add('词组', phrases.get(u.lemma), span(text, u, u))
    if (a && particle.pos === '助詞') {
      const info = phrases.get(a.quote + particle.quote + u.lemma)
      if (info) add('词组', info, span(text, a, u))
    }
    for (const [j, part] of u.tokens.entries()) {
      const aux = u.tokens[j + 1]
      if (!/^[てで]$/u.test(part.quote) || !aux || !auxiliaries.has(aux.base)) continue
      // A second connective begins a new construction. The actual inflected
      // ending belongs to the first one up to that point.
      let last = j + 1
      while (last + 1 < u.tokens.length &&
        (u.tokens[last + 1].pos === '助動詞' || u.tokens[last + 1].quote === 'ば')) last++
      add('语法', { title: '～て' + aux.base, meaning: auxiliaries.get(aux.base) },
        span(text, part, u.tokens[last]))
    }
  }
  return [...results.values()].sort((a, b) => a.start - b.start || b.end - a.end)
}
