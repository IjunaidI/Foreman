import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const here = import.meta.dirname;

export default defineConfig({
  plugins: [react()],
  resolve: {
    // `extension/` has its own node_modules (it is an npm workspace of the
    // Nimbalyst checkout), which can hold a second copy of React. Two copies in
    // one test run produce "Invalid hook call". Pin both to the root copy.
    alias: {
      react: path.resolve(here, 'node_modules/react'),
      'react-dom': path.resolve(here, 'node_modules/react-dom'),
    },
    dedupe: ['react', 'react-dom'],
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['extension/src/**/*.test.{ts,tsx}'],
  },
});
