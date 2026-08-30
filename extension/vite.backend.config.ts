import { defineConfig } from 'vite';
import { resolve } from 'path';
import { builtinModules } from 'module';

// Backend module bundle. Runs in an Electron utility process (Node), loaded by
// the host's backend bootstrap via dynamic import. Everything except Node
// builtins is bundled in, so the utility process resolves nothing at runtime.
export default defineConfig({
  mode: 'production',
  build: {
    lib: {
      entry: resolve(__dirname, 'src/backend.ts'),
      formats: ['es'],
      fileName: () => 'backend.js',
    },
    rollupOptions: {
      external: [/^node:/, ...builtinModules, /^@nimbalyst\//],
      output: { inlineDynamicImports: true },
    },
    target: 'node18',
    outDir: 'dist',
    // Do NOT wipe dist — vite.config.ts emits index.js here.
    emptyOutDir: false,
    sourcemap: true,
    minify: false,
  },
});
