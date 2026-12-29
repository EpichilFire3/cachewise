import { chmod } from 'node:fs/promises';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// npm marks the command file executable once, when it installs or links the package. A rebuild writes a new file
// without that mark, and a linked `cachewise` then stops running, so every build marks the file it wrote.
const keepCommandExecutable: Plugin = {
  name: 'keep-command-executable',
  async writeBundle(options, bundle) {
    if (options.dir === undefined) return;
    for (const file of Object.values(bundle)) {
      if (file.type === 'chunk' && file.isEntry && file.code.startsWith('#!')) await chmod(join(options.dir, file.fileName), 0o755);
    }
  },
};

export default defineConfig({
  plugins: [react(), keepCommandExecutable],
  build: { outDir: 'dist/ui', emptyOutDir: true },
  // The default 5 s is under what a screen mounted twice with every hover opened takes on a busy machine (about 10 s
  // measured at load 23 on 12 cores for Replay); the limit only catches a hang, so a test that needs longer says so itself.
  test: { include: ['src/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 30_000 },
});
