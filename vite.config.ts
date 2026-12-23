import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist/ui', emptyOutDir: true },
  // The default 5 s is under what a screen mounted twice with every hover opened takes on a busy machine (about 10 s
  // measured at load 23 on 12 cores for Replay); the limit only catches a hang, so a test that needs longer says so itself.
  test: { include: ['src/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 30_000 },
});
