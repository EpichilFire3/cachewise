import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Ticket #41, spec Behaviour 5 (the README's Install section) and Behaviour 10 (the README and the
// architecture document state the native Windows privacy exception). The documents are the software under
// test, so they are read as text. Only the git command is quoted by the spec; everything else is found by
// the markers the spec names, case-insensitively (ledger Rulings 1, 6 and 9).

const ROOT = new URL('../../', import.meta.url);

const readme = readFileSync(fileURLToPath(new URL('README.md', ROOT)), 'utf8');
const architecture = readFileSync(fileURLToPath(new URL('docs/ARCHITECTURE.md', ROOT)), 'utf8');

function sentences(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .flatMap((paragraph) => paragraph.split(/(?<=[.!?])\s+/));
}

/** Each line with whether it is a Markdown heading: a line starting with # outside a fenced block. */
function lineKinds(text: string): { line: string; heading: number }[] {
  let fenced = false;
  return text.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const level = fenced ? null : /^(#{1,6})\s/.exec(line);
    return { line, heading: level === null ? 0 : (level[1] ?? '').length };
  });
}

const headings = (text: string): string[] => lineKinds(text).filter((l) => l.heading > 0).map((l) => l.line);

/** From the heading starting "Install" to the next heading of the same or a higher level. */
function installSection(text: string): string {
  const kinds = lineKinds(text);
  const start = kinds.findIndex((l) => l.heading > 0 && /^#{1,6}\s+install/i.test(l.line));
  if (start < 0) return '';
  const level = kinds[start]?.heading ?? 1;
  const end = kinds.findIndex((l, i) => i > start && l.heading > 0 && l.heading <= level);
  return kinds
    .slice(start, end < 0 ? undefined : end)
    .map((l) => l.line)
    .join('\n');
}

const install = installSection(readme);

describe('README Install section', () => {
  it('has an Install heading', () => {
    expect(headings(readme)).toContainEqual(expect.stringMatching(/^#{1,6}\s+install/i));
  });

  it('gives the git install command', () => {
    expect(install).toContain('npm i -g github:EpichilFire3/cachewise');
  });

  it('marks the global git install as not verified until the repository is public', () => {
    const unverifiedOnNpm11 = sentences(install).filter(
      (s) => /\bnpm 11\b/i.test(s) && /\b(unverified|not verified)\b/i.test(s) && /\bpublic\b/i.test(s),
    );
    expect(unverifiedOnNpm11).not.toHaveLength(0);
  });

  it('offers npx from git before the global git install', () => {
    const lower = install.toLowerCase();
    const npx = lower.indexOf('npx github:epichilfire3/cachewise');
    const global = lower.indexOf('npm i -g github:epichilfire3/cachewise');
    expect({ npxFound: npx >= 0, globalFound: global >= 0, npxFirst: npx < global }).toEqual({
      npxFound: true,
      globalFound: true,
      npxFirst: true,
    });
  });

  it('gives the install from a clone as npm i -g .', () => {
    expect(install.toLowerCase()).toContain('npm i -g .');
  });

  it('says how to install from a clone', () => {
    expect(install).toMatch(/\bclone\b/i);
  });

  const platforms: { platform: string; marker: RegExp }[] = [
    { platform: 'macOS', marker: /\bmacos\b/i },
    { platform: 'Linux', marker: /\blinux\b/i },
    { platform: 'WSL', marker: /\bwsl\b/i },
    { platform: 'Windows', marker: /\bwindows\b/i },
  ];

  it.each(platforms)('names the platform $platform', ({ marker }) => {
    expect(install).toMatch(marker);
  });

  const verbs: { verb: string; marker: RegExp }[] = [
    { verb: 'reads', marker: /\breads?\b/i },
    { verb: 'writes', marker: /\bwrites?\b/i },
  ];

  it.each(verbs)('says what cachewise $verb', ({ marker }) => {
    expect(install).toMatch(marker);
  });

  it('says how to paste the hook snippet', () => {
    expect({ paste: /\bpaste\b/i.test(install), snippet: /\bsnippet\b/i.test(install) }).toEqual({ paste: true, snippet: true });
  });
});

describe('Windows privacy exception', () => {
  const docs: { doc: string; text: string }[] = [
    { doc: 'README', text: readme },
    { doc: 'architecture document', text: architecture },
  ];

  it.each(docs)('states it in the $doc', ({ text }) => {
    expect(sentences(text)).toContainEqual(expect.stringMatching(/windows.*\bprofile\b|\bprofile\b.*windows/i));
  });
});
