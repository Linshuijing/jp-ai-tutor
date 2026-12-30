import { editionAI } from './scripts/edition-ai.mjs'
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";


export default defineConfig({
  plugins: [react(), {
    name: 'chidoku-local-practice',
    async configureServer(server) {
      const port = server.config.server.port
      if (port !== 4195 && port !== 4196) return
      const origin = 'http://127.0.0.1:' + port
      const local = './scripts/local-lexicon.mjs?v=3'
      const {localLexicon}=await import(new URL(local,import.meta.url).href)
      const folder=loadEnv(server.config.mode,server.config.root,'CHIDOKU_')
      if (port === 4196 && folder.CHIDOKU_REVIEW_DIR) {
          const preview = './scripts/knowledge-preview.mjs'
          const {knowledgePreview} = await import(new URL(preview,import.meta.url).href)
          server.middlewares.use(knowledgePreview(folder.CHIDOKU_REVIEW_DIR))
        }
        const base=folder.CHIDOKU_MODEL_DIR || server.config.root
      server.middlewares.use(localLexicon(folder.CHIDOKU_DICTIONARY || base+'/../local-data/n2-demo/standard-v1.sqlite3', origin, folder.CHIDOKU_LEGACY_GROUPS))
      const {mode,root} = server.config
      const own=loadEnv(mode,root,'MODEL_')
      const shared=loadEnv(mode,root,'CHIDOKU_').CHIDOKU_MODEL_DIR
      const config=shared&&!Object.keys(own).length?loadEnv(mode,shared,'MODEL_'):own
      server.middlewares.use((req, _res, next) => {
        if ((req.url === '/' || req.url?.startsWith('/?')) && !['view','point','passage'].some(key=>new URL(req.url!,origin).searchParams.has(key))) req.url = '/reading.html' + req.url.slice(1)
        next()
      })
      server.middlewares.use(editionAI(config, origin))
      // Share the existing API without opening a second listener.
      const backend = './server.mjs?middleware'
      const {handleRequest, getEditionUnit, getEditionUnits} = await import(new URL(backend, import.meta.url).href)
      const morph = './scripts/local-morphology.mjs'
      const {localMorphology} = await import(new URL(morph, import.meta.url).href)
      server.middlewares.use(localMorphology(origin, getEditionUnit, getEditionUnits))
      server.middlewares.use((req,res,next) => {
        if (req.url?.startsWith('/api/')) return handleRequest(req,res)
        next()
      })
    },
  }, {
    name: 'chidoku-browser-json-equality',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === 'node:util' && importer?.replaceAll('\\','/').includes('/prototypes/r2/')) {
        return this.resolve('/src/edition/equal.mjs', importer, { skipSelf:true })
      }
    },
  }],
  server: {
    watch: { ignored: ['**/.private/**', '**/.qw-pages/**', '**/web/**'] },
    fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.private/**','**/*.sqlite3*','**/server-secrets.json']},
    allowedHosts: [
      ".muleusercontent.com",
      ".qwenworkusercontent.cn",
      ".qwenworkusercontent.com",
    ],
  },
  build: {
    rollupOptions: { input: { app:'index.html', reading:'reading.html' } },
    emptyOutDir: true,
    outDir: "web",
  },
});

