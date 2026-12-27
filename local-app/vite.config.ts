import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";


export default defineConfig({
  plugins: [react(), {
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

