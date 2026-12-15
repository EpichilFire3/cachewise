import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Ticket #41, spec Behaviour 1 and the technical constraint: the package installed from git builds the
// interface and compiles the server during the install, and its cachewise command runs on Node with no
// TypeScript runner and no bundler ("Rules out: shipping TypeScript sources to run, and tsx or vite as
// run-time dependencies"). The manifest is the contract npm installs from, so it is read as data. Installing
// into a clean prefix has no harness here (ledger matrix, partial row).

interface Manifest {
  bin?: Record<string, string>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
}

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')) as Manifest;

describe('installed package', () => {
  const buildTools: { name: string }[] = [{ name: 'tsx' }, { name: 'vite' }, { name: 'typescript' }];

  it.each(buildTools)('needs no $name at run time', ({ name }) => {
    expect(Object.keys(manifest.dependencies ?? {})).not.toContain(name);
  });

  it('runs the cachewise command from a compiled JavaScript file', () => {
    expect(manifest.bin?.['cachewise']).toMatch(/\.(c|m)?js$/);
  });

  it('builds during the install', () => {
    expect(manifest.scripts?.['prepare']).toMatch(/\bbuild\b/);
  });
});
