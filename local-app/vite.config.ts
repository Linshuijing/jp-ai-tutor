import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";


export default defineConfig({
  plugins: [react(), {
    name: 'chidoku-local-practice',
    async configureServer(server) {
      if(server.config.server.port!==4195) return
      const local = './scripts/local-lexicon.mjs'
      const {localLexicon}=await import(new URL(local,import.meta.url).href)
      const folder=loadEnv(server.config.mode,server.config.root,'CHIDOKU_')
      const base=folder.CHIDOKU_MODEL_DIR || server.config.root
      server.middlewares.use(localLexicon(folder.CHIDOKU_DICTIONARY || base+'/../local-data/n2-demo/standard-v1.sqlite3'))
      const entry = './scripts/edition-ai.mjs'
      const {editionAI} = await import(new URL(entry, import.meta.url).href)
      const {mode,root} = server.config
      const own=loadEnv(mode,root,'MODEL_')
      const shared=loadEnv(mode,root,'CHIDOKU_').CHIDOKU_MODEL_DIR
      const config=shared&&!Object.keys(own).length?loadEnv(mode,shared,'MODEL_'):own
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url?.startsWith('/?')) req.url = '/reading.html' + req.url.slice(1)
        next()
      })
      server.middlewares.use(editionAI(config))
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

