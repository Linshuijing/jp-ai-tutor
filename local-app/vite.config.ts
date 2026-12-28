import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";


export default defineConfig({
  plugins: [react(), {
    name: 'chidoku-local-practice',
    async configureServer(server) {
      if(server.config.server.port!==4195) return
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

