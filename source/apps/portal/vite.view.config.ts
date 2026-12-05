import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version as string;

// The dashboard the Worker serves inside a client's WordPress (view.tsx): one script and one
// stylesheet, built into the Worker itself (workers/edge/build.mjs reads them).
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version), 'process.env.NODE_ENV': '"production"' },
  base: './',
  resolve: { alias: { '@admin': fileURLToPath(new URL('../admin/src', import.meta.url)) } },
  build: {
    outDir: fileURLToPath(new URL('../../workers/edge/dist-view', import.meta.url)),
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      input: fileURLToPath(new URL('./src/view.tsx', import.meta.url)),
      output: {
        inlineDynamicImports: true,
        entryFileNames: 'view.js',
        assetFileNames: (info) => (info.names?.some((n) => n.endsWith('.css')) ? 'view.css' : '[name][extname]'),
      },
    },
  },
});
