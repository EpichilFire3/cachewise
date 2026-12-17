import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Ticket #53, spec Behaviour 24: "`--help` and the README list it". The README is the software under test,
// read as text; the marker is the option's own name, which the spec quotes.

const readme = readFileSync(fileURLToPath(new URL('../../README.md', import.meta.url)), 'utf8');

describe('README', () => {
  it('lists the --demo option', () => {
    expect(readme).toContain('--demo');
  });
});
