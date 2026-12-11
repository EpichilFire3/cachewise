import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Spec Behaviour 26 (README) and Behaviour 27 (architecture document). Both files are read as text,
// the contracts the bundle names for these criteria. Markers are the names the ticket uses, matched
// case-insensitively inside one sentence (ledger Rulings 4 to 6); no phrasing is guessed.

function readRepoFile(path: string): string {
  return readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8');
}

/** The text's sentences, each on one line: paragraphs joined, whitespace collapsed, split after . ! or ?. */
function sentences(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .flatMap((paragraph) => paragraph.split(/(?<=[.!?])\s+/));
}

const readme = readRepoFile('README.md');
const architecture = readRepoFile('docs/ARCHITECTURE.md');

describe('README', () => {
  const parts: { part: string; marker: RegExp }[] = [
    { part: 'history dashboard', marker: /history dashboard/i },
    { part: 'replay', marker: /replay/i },
    { part: 'live view', marker: /live view/i },
    { part: 'notify hook', marker: /notify hook/i },
  ];

  it.each(parts)('names the built part $part', ({ marker }) => {
    expect(readme).toMatch(marker);
  });

  // Ruling 5: npm is the package manager; the manifest scripts are dev, start and test.
  const commands: { name: string; command: RegExp }[] = [
    { name: 'install', command: /\bnpm (install|ci)\b/ },
    { name: 'start', command: /\bnpm (run )?start\b/ },
    { name: 'development', command: /\bnpm run dev\b/ },
    { name: 'suite', command: /\bnpm (run )?test\b/ },
  ];

  it.each(commands)('gives the $name command', ({ command }) => {
    expect(readme).toMatch(command);
  });

  it('names the address 127.0.0.1', () => {
    expect(readme).toContain('127.0.0.1');
  });

  it('names the default port 4178', () => {
    expect(readme).toMatch(/\b4178\b/);
  });

  it('keeps the note about the unrelated 2026 paper of the same name', () => {
    expect(sentences(readme)).toContainEqual(expect.stringMatching(/2026.*paper|paper.*2026/i));
  });

  // Ruling 6.
  it('does not say that nothing is built', () => {
    expect(sentences(readme).filter((s) => /\bnothing\s+(is\s+|has\s+been\s+)?(yet\s+)?built\b/i.test(s))).toEqual([]);
  });
});

describe('architecture document', () => {
  it('does not say that the core and server folders hold colocated test files', () => {
    expect(
      sentences(architecture).filter((s) => /co-?located/i.test(s) && /\btests?\b/i.test(s) && /\b(core|server)\b/i.test(s)),
    ).toEqual([]);
  });

  // Ruling 4: the codemap's heading is not in the bundle, so the sentence is looked for in the whole document.
  it('says that the screen is chosen by the URL fragment', () => {
    expect(sentences(architecture)).toContainEqual(expect.stringMatching(/fragment.*screen|screen.*fragment/i));
  });

  it('says that the shell has its own stylesheet', () => {
    expect(sentences(architecture)).toContainEqual(expect.stringMatching(/shell.*style ?sheet|style ?sheet.*shell/i));
  });
});
