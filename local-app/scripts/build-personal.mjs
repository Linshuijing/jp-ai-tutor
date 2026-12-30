import { build as browser } from 'vite'
import { build as server } from 'esbuild'
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile, rename, mkdir, cp, mkdtemp, rm } from 'node:fs/promises'
import { resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTokenizer, tokenizeLine } from './local-morphology.mjs'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
// Private owner edition only. Do not implicitly ship additional locally imported articles.
for (const [file, digest] of Object.entries({
  'articles.mjs': 'cff24bb7da97c7502ff0161fd371319a4889afaf9747469417dc2dc487e26cf4',
  'packs.json': '3cacc73a3c7ce2cf988f7199f90780b01aa523ccd2f8ba1b0a41a282a672507d',
})) {
  const source = (await readFile('src/edition/' + file, 'utf8')).replaceAll('\r\n', '\n')
  if (createHash('sha256').update(source).digest('hex') !== digest)
    throw Error(file + ' 已变化，请先审核个人版材料范围。')
}
// Precompute only the already approved personal material. No full tokenizer,
// local dictionaries or external article APIs are needed on the hosted site.
const { articles } = await import('../src/edition/articles.mjs')
const packs = JSON.parse(await readFile('src/edition/packs.json', 'utf8'))
const tokenizer = await loadTokenizer()
const lines = {}
for (const { snapshot, questions } of [...articles, ...packs]) {
  const { articleId, articleVersion, paragraphs } = snapshot
  lines[articleId] = { articleVersion, rows: paragraphs.map((s) => tokenizeLine(tokenizer, s)) }
  if (questions?.length) {
    const text = questions.flatMap((q) => [q.stem, ...q.options])
    lines[articleId + '-questions'] = {
      articleVersion: articleVersion + '-q1',
      rows: text.map((s) => tokenizeLine(tokenizer, s)),
    }
  }
}
const dir = resolve('.qw-pages/personal')
await mkdir('.qw-pages', { recursive: true })
const stage = await mkdtemp(resolve('.qw-pages/stage-'))
const localOnly = /n2[/\\](sample|question-notes)\.json$/
const empty = resolve('scripts/empty-sample.json')
const client = await browser({
  configFile: false,
  envFile: false,
  define: { __CHIDOKU_PERSONAL_LINES__: JSON.stringify(lines) },
  publicDir: false,
  resolve: {
    alias: [
      { find: '../n2/question-notes.json', replacement: empty },
      { find: '../n2/sample.json', replacement: empty },
      { find: 'node:util', replacement: resolve('src/edition/equal.mjs') },
    ],
  },
  build: { outDir: stage + '/web', rollupOptions: { input: resolve('reading.html') } },
})
for (const chunk of client.output) {
  if (chunk.type === 'chunk' && Object.keys(chunk.modules).some((id) => localOnly.test(id)))
    throw Error('本地样本进入前端')
}
await rename(stage + '/web/reading.html', stage + '/web/index.html')
const result = await server({
  entryPoints: ['scripts/personal-server.mjs'],
  platform: 'node',
  target: 'node22',
  bundle: true,
  format: 'esm',
  outfile: stage + '/start.mjs',
  metafile: true,
  plugins: [
    {
      name: 'exclude-local',
      setup(b) {
        b.onResolve({ filter: localOnly }, () => ({ path: empty }))
      },
    },
  ],
})
if (Object.keys(result.metafile.inputs).some((id) => localOnly.test(id))) throw Error('本地样本进入服务端')
await writeFile(
  stage + '/package.json',
  JSON.stringify(
    {
      name: 'chidoku-personal',
      version: '1.3.0',
      private: true,
      type: 'module',
      engines: { node: '>=22' },
      scripts: { start: 'node start.mjs' },
    },
    null,
    2
  )
)
await rm(dir, { recursive: true, force: true })
await cp(stage, dir, { recursive: true })
await rm(stage, { recursive: true, force: true, maxRetries: 5 })
console.log('知読 v1.3 个人版已生成于', dir)

// Fresh web build + versioned QW adapter. Never copy the delivery tree or production secrets.
const site=resolve('.qw-pages/chidoku')
await rm(site,{recursive:true,force:true,maxRetries:5})
await mkdir(site,{recursive:true})
await cp(dir+'/web',site+'/web',{recursive:true})
for(const f of ['login.html','setup.html','assets/auth.js','assets/auth.css','assets/settings.js','assets/settings.css']){
  await cp('qw/ui/'+f,site+'/web/'+f)
}
// The public sign-in screen cannot request the authenticated reading assets.
const cover = await readFile('src/fuji/dawn.webp')
await writeFile(site+'/web/assets/auth.css', (await readFile('qw/ui/assets/auth.css','utf8')) +
  '\n:root{--summit:url(data:image/webp;base64,'+cover.toString('base64')+')}\n')
for(const name of ['auth','config','crypto','http','model-config','store','store-file','store-supabase']){
  await cp('qw/server/'+name+'.mjs',site+'/server/'+name+'.mjs')
}
await cp('qw/start.mjs',site+'/start.mjs')
await cp(dir+'/package.json',site+'/package.json')
const html=await readFile(site+'/web/index.html','utf8')
await writeFile(site+'/web/index.html',html.replace('</head>','<link rel="stylesheet" href="/assets/settings.css"><script type="module" src="/assets/settings.js"></script></head>'))
const runtime=await server({
 stdin:{contents:"export { exercise, valid, tutorInput, checkImages, modelResult } from './scripts/edition-ai.mjs'; export {targets} from './src/edition/practice.mjs'",resolveDir:process.cwd()},
 bundle:true,platform:'node',target:'node22',format:'esm',metafile:true,outfile:site+'/practice.mjs',
 plugins:[{name:'exclude-local',setup(b){b.onResolve({filter:localOnly},()=>({path:empty}))}}]
})
if(Object.keys(runtime.metafile.inputs).some(id=>localOnly.test(id)))throw Error('本地样本进入服务端')
// Fingerprint the clean build before the private deployment host supplies its secrets.
const digest = createHash('sha256')
const files = (await readdir(site, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile())
  .map(entry => relative(site, resolve(entry.parentPath, entry.name)).replaceAll('\\', '/')).sort()
for (const file of files) {
  if (!/^(?:web\/|server\/|(?:start|practice)\.mjs$|package\.json$)/.test(file)) throw Error('发布目录存在非预期文件')
  const bytes = await readFile(resolve(site, file))
  digest.update(JSON.stringify([file, bytes.length])).update(bytes)
}
const buildId = digest.digest('hex').slice(0, 20)
const entry = await readFile(site + '/start.mjs', 'utf8')
if (entry.split('__CHIDOKU_BUILD__').length !== 2) throw Error('发布标识占位异常')
await writeFile(site + '/start.mjs', entry.replace('__CHIDOKU_BUILD__', buildId))
console.log('QW Pages 无密钥更新文件：',site,'buildId',buildId)
