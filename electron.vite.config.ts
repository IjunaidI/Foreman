import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

/**
 * Three bundles. Main is ESM (the root package is `type: module`) with the
 * Claude Agent SDK left external: it is ESM-only and finds its native binary
 * through `import.meta.url`, so inlining it would break that resolution.
 * Preload is forced to CJS so the renderer can stay sandboxed.
 */
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: { lib: { entry: 'app/main/index.ts' } },
  },
  preload: {
    build: {
      lib: { entry: 'app/preload.ts' },
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: 'app/renderer',
    plugins: [react()],
    resolve: {
      alias: {
        react: path.resolve('node_modules/react'),
        'react-dom': path.resolve('node_modules/react-dom'),
      },
      dedupe: ['react', 'react-dom'],
    },
    build: { rollupOptions: { input: 'app/renderer/index.html' } },
  },
});
