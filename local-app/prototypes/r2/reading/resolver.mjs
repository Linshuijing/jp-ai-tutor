// A pure router over supplied annotations. It never infers an unverified usage.
const nonempty = s => typeof s === "string" && s.trim().length > 0 && s.isWellFormed()
const keysAre = (o,names) => o && typeof o === "object" && !Array.isArray(o) &&
  Object.keys(o).length === names.length && names.every(k => Object.hasOwn(o,k))
const positive = n => Number.isSafeInteger(n) && n > 0
const validUsage = u => keysAre(u,["entryId","usageId","usageVersion"]) &&
  nonempty(u.entryId) && nonempty(u.usageId) && positive(u.usageVersion)
function validAlias(a) {
  if (!keysAre(a,["namespace","legacyKey","mappingVersion","state",
    a?.state === "verified" ? "target" : "candidates"])) return false
  if (!nonempty(a?.namespace) || !nonempty(a.legacyKey) || !positive(a.mappingVersion)) return false
  if (a.state === "verified") return validUsage(a.target) && !("candidates" in a)
  return a.state === "pending" && !("target" in a) &&
    Array.isArray(a.candidates) && a.candidates.every(validUsage) &&
    new Set(a.candidates.map(u=>u.usageId)).size === a.candidates.length
}

function validSnapshot(s) {
  if (!keysAre(s,["articleId","articleVersion","paragraphs","materialFamilyId","rights"]) ||
      !nonempty(s.materialFamilyId) || !keysAre(s.rights,["uses","basis"])) return false
  const {uses,basis} = s.rights
  return Array.isArray(uses) && uses.every(nonempty) && (basis === null ? !uses.length : nonempty(basis)) &&
    Array.isArray(s.paragraphs) && s.paragraphs.length > 0 &&
    Array.from(s.paragraphs).every(p=>nonempty(p) && !/[\r\n]/.test(p))
}

function splitsPair(s,i) {
  return /[\uD800-\uDBFF]/.test(s[i-1]) && /[\uDC00-\uDFFF]/.test(s[i])
}

function validSpans(paragraphs, spans) {
  if (!Array.isArray(spans) || !spans.length) return false
  let prev
  for (const part of spans) {
    if (!keysAre(part,["p","start","end","quote"])) return false
    const {p,start,end,quote} = part
    if (![p,start,end].every(Number.isSafeInteger) || p < 0 || p >= paragraphs.length) return false
    const s = paragraphs[p]
    if (start < 0 || end <= start || end > s.length || s.slice(start,end) !== quote ||
        splitsPair(s,start) || splitsPair(s,end)) return false
    if (prev && (prev.p > p || (prev.p === p && prev.end > start))) return false
    prev = part
  }
  return true
}

const contains = (a,b) => a.p === b.p && a.start <= b.start && a.end >= b.end
const touches = (a,b) => a.p === b.p && a.start < b.end && a.end > b.start
const covers = (outer,inner) => inner.every(x => outer.some(y => contains(y,x)))
const same = (a,b) => a.length === b.length && a.every((x,i) =>
  x.p === b[i].p && x.start === b[i].start && x.end === b[i].end)
const width = spans => spans.reduce((n,x) => n + x.end - x.start, 0)

const exactPriority = {word: 1, phrase: 2, grammar: 3, form: 4}
function rank(item, raw, grammarMode, threshold, multipleWords) {
  const {kind,scope,anchors} = item
  const exact = same(scope,raw)
  if (kind === "sentence") return [-1,"sentence-exact"]
  const inside = covers(scope,raw)
  if (kind === "grammar" && inside) {
    if (anchors) {
      // Gaps inside a scope are ordinary text. Selecting across marks can link them.
      const hitCount = anchors.filter(a => raw.some(x => touches(a,x))).length
      if (covers(anchors,raw) || hitCount >= 2)
        return [grammarMode ? 0 : 3,"grammar-anchor"]
      if (exact) return [grammarMode ? 0 : 3,"grammar-exact"]
    } else if (scope.length === 1 && raw.length === 1) {
      // A-stage fallback for unmarked references. Do not extrapolate across gaps.
      const enough = width(raw) >= 4 && width(raw) >= threshold * width(scope)
      if (exact && grammarMode) return [0,"grammar-exact"]
      if (!exact && enough && (grammarMode || multipleWords))
        return [grammarMode ? 0 : 6,"grammar-range"]
    }
  }
  if (exact) return [exactPriority[kind],kind+"-exact"]
  if (kind === "word" && inside) return [5,"word-completion"]
  return [9,"overlap-only"]
}

const invalid = reason => ({status:"invalid",reason})
export function resolveSelection(snapshot, data, request) {
  if (![snapshot,data,request].every(x => nonempty(x?.articleId) && nonempty(x.articleVersion)))
    return invalid("article-ref")
  const {articleId,articleVersion,paragraphs} = snapshot
  if ([data,request].some(x => x.articleId !== articleId || x.articleVersion !== articleVersion))
    return {status:"stale",reason:"snapshot-mismatch"}
  const {raw,mode="original",threshold=0.8} = request
  if (!validSnapshot(snapshot) || !validSpans(paragraphs,raw)) return invalid("raw-or-text")
  if (!["original","grammar"].includes(mode) || !Number.isFinite(threshold) ||
      threshold <= 0 || threshold > 1) return invalid("policy")
  if (!Array.isArray(data.occurrences)) return invalid("annotations")
  const ids = new Set(), pool = []
  for (const item of data.occurrences) {
    if (!nonempty(item?.occurrenceId) || ids.has(item.occurrenceId) || !nonempty(item.label) ||
        typeof item.kind !== "string" ||
        !(item.kind === "sentence" || Object.hasOwn(exactPriority,item.kind)) ||
        !validSpans(paragraphs,item.scope) ||
        (item.anchors !== undefined && (item.kind !== "grammar" ||
          !validSpans(paragraphs,item.anchors) || !covers(item.scope,item.anchors))) ||
        (item.legacyAlias !== undefined && !validAlias(item.legacyAlias)))
      return invalid("annotation")
    ids.add(item.occurrenceId)
    if (item.kind === "sentence" ? same(item.scope,raw) :
        item.scope.some(s => raw.some(x => touches(s,x)))) pool.push(item)
  }
  const multiple = pool.filter(r => r.kind === "word").length >= 2
  const ranked = pool.map(item => {
    const [priority,reason] = rank(item,raw,mode === "grammar",threshold,multiple)
    const {occurrenceId,kind,label,scope,anchors,legacyAlias} = item
    const candidate = {occurrenceId,kind,label,scope,reason}
    if (anchors) candidate.anchors = anchors
    if (legacyAlias) candidate.legacyAlias = legacyAlias
    if (legacyAlias?.state === "verified") candidate.target = legacyAlias.target
    return {priority,size:width(anchors ?? scope),candidate}
  }).sort((a,b) => a.priority-b.priority || a.size-b.size ||
    a.candidate.occurrenceId.localeCompare(b.candidate.occurrenceId))
  const candidates = ranked.map(r => r.candidate)
  const [best,next] = ranked
  if (!best || best.priority === 9) return {status:"unavailable",candidates}
  // IDs stabilize the candidate list but never settle semantic ties.
  if (next && best.priority === next.priority && best.size === next.size)
    return {status:"ambiguous",candidates}
  const primary = best.candidate
  const expanded = primary.reason === "grammar-anchor" && covers(primary.anchors,raw)
    ? primary.anchors : primary.scope
  return {status:"matched",primary,candidates,anchor:{articleId,articleVersion,raw,expanded}}
}
