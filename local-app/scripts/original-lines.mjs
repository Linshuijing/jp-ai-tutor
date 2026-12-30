import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { tokenizeLine } from './local-morphology.mjs'

// Both editions include exactly the same six approved readings and four questions.
export async function originalLines(tokenizer) {
  for (const [file, digest] of Object.entries({
    'articles.mjs': 'cff24bb7da97c7502ff0161fd371319a4889afaf9747469417dc2dc487e26cf4',
    'packs.json': '3cacc73a3c7ce2cf988f7199f90780b01aa523ccd2f8ba1b0a41a282a672507d',
  })) {
    const source = (await readFile('src/edition/' + file, 'utf8')).replaceAll('\r\n', '\n')
    if (createHash('sha256').update(source).digest('hex') !== digest)
      throw Error(file + ' 已变化，请先审核个人版材料范围。')
  }
  const { articles } = await import('../src/edition/articles.mjs')
  const packs = JSON.parse(await readFile('src/edition/packs.json', 'utf8'))
  const lines = {}
  for (const { snapshot, questions } of [...articles, ...packs]) {
    const { articleId, articleVersion, paragraphs } = snapshot
    lines[articleId] = { articleVersion, rows: paragraphs.map((s) => tokenizeLine(tokenizer, s)) }
    if (questions?.length) {
      lines[articleId + '-questions'] = {
        articleVersion: articleVersion + '-q1',
        rows: questions.flatMap((q) => [q.stem, ...q.options]).map((s) => tokenizeLine(tokenizer, s)),
      }
    }
  }
  return lines
}
