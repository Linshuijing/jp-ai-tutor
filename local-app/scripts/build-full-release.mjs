import { build as browser } from 'vite'
import { build as server } from 'esbuild'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { originalLines } from './original-lines.mjs'
import { validateJlptData } from './validate-jlpt-v13.mjs'
import { registerArchive } from '../src/edition/jlpt.mjs'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile, rename, mkdir, cp, mkdtemp, rm } from 'node:fs/promises'
import { resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTokenizer, unitLines } from './local-morphology.mjs'
import { newTeachingIndex, indexPage } from '../src/edition/teaching-index.mjs'
import { reviewedPositions } from '../src/edition/reviewed-positions.mjs'
import { readingUnits, editionUnit, auditSummary } from '../shared/jlpt-corpus.mjs'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))

// This is the explicitly requested public full-corpus build. It uses only the
// local N1/N2/N3 reading snapshots already tracked in data/. Personal notes,
// local databases, model settings and source paths are never copied.
const [n2, n1, n3, validation] = await Promise.all([
  readFile('data/n2-reading.json', 'utf8').then(JSON.parse),
  readFile('data/jlpt-reading.json', 'utf8').then(JSON.parse),
  readFile('data/n3-reading.json', 'utf8').then(JSON.parse),
  readFile('data/jlpt-v13-validation.json', 'utf8').then(JSON.parse),
])
const sourceUnits = readingUnits(n2.articles, n1.articles, n3.articles)
const corpus = {
  units: sourceUnits.map(editionUnit),
  audit: auditSummary(validation),
}
if (corpus.audit.ok !== true || corpus.audit.reading.totalArticles !== 968 || corpus.audit.reading.totalQuestions !== 1931)
  throw Error('全量 JLPT 语料审计数量不符合 968 篇 / 1931 题')

assert.deepEqual(validation, validateJlptData(), '复核清单与输入文件不一致，请先运行 npm run jlpt:validate')
registerArchive(corpus)

const localOnly = /n2[/\\](sample|question-notes)\.json$/
const empty = resolve('scripts/empty-sample.json')
await mkdir('.qw-pages', { recursive: true })
const stage = await mkdtemp(resolve('.qw-pages/full-stage-'))
const dir = resolve('.qw-pages/full')
const packDir = resolve(stage, 'server/reading-pack')

// Hash the uncompressed JSON so a browser can verify the response after
// transparent HTTP decompression, even if a release changes mid-session.
async function pack(value) {
  const bytes = Buffer.from(JSON.stringify(value))
  const hash = createHash('sha256').update(bytes).digest('hex')
  await writeFile(resolve(packDir, hash + '.json.gz'), gzipSync(bytes, { level: 9 }))
  return hash
}

try {
  await mkdir(packDir, { recursive: true })
  const tokenizer = await loadTokenizer()
  const resources = {
    archive: await pack({ ...corpus, positions: [...reviewedPositions] }),
    lines: { originals: await pack(await originalLines(tokenizer)) },
  }
  // Process one session at a time. Its body and question pages share a download.
  const teaching = newTeachingIndex()
  for (const [exam, units] of Object.entries(Object.groupBy(corpus.units, (unit) => unit.exam))) {
    const lines = {}
    for (const unit of units) {
      Object.assign(lines, unitLines(unit, tokenizer))
    }
    for (const [id, part] of Object.entries(lines)) indexPage(teaching, id, part)
    resources.lines[exam] = await pack(lines)
  }
  resources.teaching = await pack(teaching)

  const client = await browser({
    configFile: false,
    envFile: false,
    define: {
      __CHIDOKU_FULL_CORPUS__: JSON.stringify(resources),
    },
    publicDir: false,
    resolve: {
      alias: [
        { find: './reviewed-positions.mjs', replacement: resolve('scripts/empty-positions.mjs') },
        { find: '../n2/question-notes.json', replacement: empty },
        { find: '../n2/sample.json', replacement: empty },
        { find: 'node:util', replacement: resolve('src/edition/equal.mjs') },
      ],
    },
    build: {
      outDir: stage + '/web',
      rollupOptions: {
        input: resolve('reading.html'),
        output: { manualChunks: { react: ['react', 'react-dom/client'] } },
      },
    },
  })
  for (const chunk of client.output) {
    if (chunk.type === 'chunk' && Object.keys(chunk.modules).some((id) => localOnly.test(id)))
      throw Error('本地样本进入全量前端')
  }
  await rename(stage + '/web/reading.html', stage + '/web/index.html')

  const runtime = await server({
    stdin: {
      contents:
        "export { exercise, valid, tutorInput, checkImages, modelResult } from './scripts/edition-ai.mjs'; export {targets} from './src/edition/practice.mjs'",
      resolveDir: process.cwd(),
    },
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    metafile: true,
    outfile: stage + '/practice.mjs',
    plugins: [{ name: 'exclude-local', setup(b) { b.onResolve({ filter: localOnly }, () => ({ path: empty })) } }],
  })
  if (Object.keys(runtime.metafile.inputs).some((id) => localOnly.test(id))) throw Error('本地样本进入全量服务端')

  await writeFile(
    stage + '/package.json',
    JSON.stringify(
      {
        name: 'chidoku-full',
        version: '1.3.0',
        private: true,
        type: 'module',
        engines: { node: '>=22' },
        scripts: { start: 'node start.mjs' },
      },
      null,
      2,
    ),
  )

  await rm(dir, { recursive: true, force: true })
  await cp(stage, dir, { recursive: true })

  // Add the same authenticated QW shell used by the existing deployment.
  const site = resolve('.qw-pages/chidoku-full')
  await rm(site, { recursive: true, force: true, maxRetries: 5 })
  await mkdir(site, { recursive: true })
  await cp(dir + '/server', site + '/server', { recursive: true })
  await cp(dir + '/web', site + '/web', { recursive: true })
  for (const file of ['login.html', 'setup.html', 'assets/auth.js', 'assets/auth.css', 'assets/settings.js', 'assets/settings.css'])
    await cp('qw/ui/' + file, site + '/web/' + file)
  const cover = await readFile('src/fuji/dawn.webp')
  await writeFile(
    site + '/web/assets/auth.css',
    (await readFile('qw/ui/assets/auth.css', 'utf8')) +
      '\n:root{--summit:url(data:image/webp;base64,' + cover.toString('base64') + ')}\n',
  )
  for (const name of ['auth', 'config', 'crypto', 'http', 'model-config', 'store', 'store-file', 'store-supabase'])
    await cp('qw/server/' + name + '.mjs', site + '/server/' + name + '.mjs')
  await cp('qw/start.mjs', site + '/start.mjs')
  await cp(dir + '/package.json', site + '/package.json')
  const html = await readFile(site + '/web/index.html', 'utf8')
  await writeFile(site + '/web/index.html', html.replace('</head>', '<link rel="stylesheet" href="/assets/settings.css"><script type="module" src="/assets/settings.js"></script></head>'))
  await cp(dir + '/practice.mjs', site + '/practice.mjs')

  const digest = createHash('sha256')
  const files = (await readdir(site, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(site, resolve(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .sort()
  for (const file of files) {
    if (!/^(?:web\/|server\/|(?:start|practice)\.mjs$|package\.json$)/.test(file)) throw Error('发布目录存在非预期文件')
    const bytes = await readFile(resolve(site, file))
    digest.update(JSON.stringify([file, bytes.length])).update(bytes)
  }
  const buildId = digest.digest('hex').slice(0, 20)
  const entry = await readFile(site + '/start.mjs', 'utf8')
  if (entry.split('__CHIDOKU_BUILD__').length !== 2) throw Error('发布标识占位异常')
  await writeFile(site + '/start.mjs', entry.replace('__CHIDOKU_BUILD__', buildId))
  const manifest = {
    mode: 'full',
    version: '1.3',
    buildId,
    articles: corpus.audit.reading.totalArticles,
    questions: corpus.audit.reading.totalQuestions,
    exams: corpus.audit.exams.total,
    archiveFiles: files.length,
    resources,
  }
  await writeFile('.qw-pages/full-release-manifest.json', JSON.stringify(manifest, null, 2) + '\n')
  console.log('知読 v1.3 全量发布包已生成于', site)
  console.log(JSON.stringify({ ...manifest, resources: Object.keys(resources.lines).length + 2 }))
} finally {
  await rm(stage, { recursive: true, force: true, maxRetries: 5 })
}
