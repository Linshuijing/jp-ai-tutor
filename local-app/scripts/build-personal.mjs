import { build as browser } from 'vite'
import { build as server } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFile, writeFile, rename, mkdir, cp, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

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
const dir = resolve('.qw-pages/personal')
await mkdir('.qw-pages', { recursive: true })
const stage = await mkdtemp(resolve('.qw-pages/stage-'))
const localOnly = /n2[/\\]sample\.json$/
const empty = resolve('scripts/empty-sample.json')
const client = await browser({
  configFile: false,
  envFile: false,
  publicDir: false,
  resolve: {
    alias: [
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
      version: '1.1.0-dev',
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
console.log('知読 v1.1 个人版已生成于', dir)
