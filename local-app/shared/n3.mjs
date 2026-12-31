// This list is part of the import contract, not a guess from missing answers.
const reference = new Set(['2012-07', '2016-12', '2019-07', '2021-07', '2026-07'])
export const n3Status = date => date === '2020-12' ? 'ungraded'
  : reference.has(date) ? 'web-supplemented-practice' : 'machine-reviewed'
export const n3Kind = i => i <= 4 ? '短篇' : i <= 6 ? '中篇' : i === 7 ? '长篇' : '信息检索'
export const n3Sessions = Array.from({ length: 33 }, (_, i) =>
  (2010 + Math.floor(i / 2)) + (i % 2 ? '-12' : '-07')).filter(d => !['2010-12', '2020-07'].includes(d))

export function n3Mode(exam, status) {
  if (!exam.startsWith('N3-')) return null
  const date = exam.slice(3)
  if (!n3Sessions.includes(date) || status !== n3Status(date)) throw Error('N3 场次或判分来源异常')
  return status === 'ungraded' ? 'ungraded' : status === 'machine-reviewed' ? 'machine' : 'reference'
}
