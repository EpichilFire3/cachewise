import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Ticket #45, criteria 13 and 14: spec cachewise-others Behaviour 50 (the architecture document names the
// status line reports, the hook receipt and the status line receipt as state held in memory only; the README's
// hook section gains the status line snippet: where to paste it, what it sends, the terminal CLI caveat) and the
// Verification line (the Windows checklist's Live card item reads the hook receipt; new items run the snippet
// in a terminal CLI Claude Code and by hand under PowerShell, cmd and Git Bash). The documents are the software
// under test, so they are read as text, as projectDocs.test.ts and planUsageDocs.test.ts read them; markers are
// the names the ticket and spec use, matched case-insensitively.

const ROOT = new URL('../../', import.meta.url);

const readme = readFileSync(fileURLToPath(new URL('README.md', ROOT)), 'utf8');
const architecture = readFileSync(fileURLToPath(new URL('docs/ARCHITECTURE.md', ROOT)), 'utf8');
const checklist = readFileSync(fileURLToPath(new URL('docs/WINDOWS_CHECKLIST.md', ROOT)), 'utf8');

const HEADING = /^(#{1,6})\s/;
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s/;

/** Each heading with the lines under it up to the next heading of any level, whitespace collapsed. */
function ownSections(text: string): string[] {
  const out: string[][] = [];
  for (const line of text.split('\n')) {
    if (HEADING.test(line) || out.length === 0) out.push([]);
    out[out.length - 1]!.push(line);
  }
  return out.map((lines) => lines.join(' ').replace(/\s+/g, ' '));
}

/** Each section whose heading matches `pattern`, with its subsections (up to the next heading of its level or higher). */
function sectionsUnder(text: string, pattern: RegExp): string[] {
  const lines = text.split('\n');
  const out: string[] = [];
  lines.forEach((line, start) => {
    const head = HEADING.exec(line);
    if (head === null || !pattern.test(line)) return;
    const level = head[1]!.length;
    const rest = lines.slice(start + 1);
    const stop = rest.findIndex((l) => {
      const next = HEADING.exec(l);
      return next !== null && next[1]!.length <= level;
    });
    out.push([line, ...(stop < 0 ? rest : rest.slice(0, stop))].join(' ').replace(/\s+/g, ' '));
  });
  return out;
}

/** Each list item with its continuation lines and nested items, whitespace collapsed. */
function listItems(text: string): string[] {
  const lines = text.split('\n');
  const out: string[] = [];
  lines.forEach((line, start) => {
    const item = LIST_ITEM.exec(line);
    if (item === null) return;
    const indent = item[1]!.length;
    const rest = lines.slice(start + 1);
    const stop = rest.findIndex((l) => {
      const nested = LIST_ITEM.exec(l);
      return l.trim() === '' || HEADING.test(l) || (nested !== null && nested[1]!.length <= indent);
    });
    out.push([line, ...(stop < 0 ? rest : rest.slice(0, stop))].join(' ').replace(/\s+/g, ' '));
  });
  return out;
}

describe('architecture document', () => {
  // Behaviour 50: "names the status line reports, the hook receipt and the status line receipt as state held in
  // memory only". The three and the word memory are looked for under one heading.
  it('names the status line reports, the hook receipt and the status line receipt as memory-only state in one section', () => {
    expect(ownSections(architecture)).toContainEqual(
      expect.stringMatching(/^(?=.*status line reports?\b)(?=.*hook receipt)(?=.*status line receipt)(?=.*\bmemory\b)/i),
    );
  });
});

describe('README hook section', () => {
  // Behaviour 50: "The README's hook section gains the status line snippet: where to paste it, what it sends, and
  // the terminal CLI caveat of behaviour 34." Where to paste it is Claude Code's settings file (Behaviour 34).
  const markers: { marker: string; pattern: RegExp }[] = [
    { marker: 'the status line snippet', pattern: /status ?line/i },
    { marker: 'the session id it sends', pattern: /session[_ ]id/i },
    { marker: 'the prompt_cache it sends', pattern: /prompt[_ ]cache/i },
    { marker: 'the terminal CLI caveat', pattern: /terminal cli/i },
    { marker: "Claude Code's settings file", pattern: /settings/i },
  ];

  it.each(markers)('names $marker in the README hook section', ({ pattern }) => {
    expect(sectionsUnder(readme, /hook/i)).toContainEqual(expect.stringMatching(pattern));
  });

  it('puts the status line snippet, what it sends and the terminal CLI caveat in one hook section', () => {
    expect(sectionsUnder(readme, /hook/i)).toContainEqual(
      expect.stringMatching(/^(?=.*status ?line)(?=.*session[_ ]id)(?=.*prompt[_ ]cache)(?=.*terminal cli)/i),
    );
  });
});

describe('Windows checklist', () => {
  // Ticket criterion 14 and the spec's Verification line.
  const items: { marker: string; pattern: RegExp }[] = [
    { marker: 'the hook receipt reading read early', pattern: /read early/i },
    { marker: 'the hook receipt reading ignored, route off', pattern: /ignored, route off/i },
    { marker: "the card's Claude Code says line", pattern: /claude code says/i },
    { marker: 'the snippet in a terminal CLI Claude Code', pattern: /^(?=.*status ?line)(?=.*terminal)/i },
    { marker: 'the status line with cachewise stopped and no visible delay', pattern: /^(?=.*\bstop)(?=.*delay)(?=.*status ?line)/i },
    { marker: 'only session_id and prompt_cache received', pattern: /^(?=.*session_id)(?=.*prompt_cache)/i },
    { marker: 'within 300 ms of a bare node -e 0', pattern: /^(?=.*300 ?ms)(?=.*node -e 0)/i },
  ];

  it.each(items)('has a checklist item naming $marker', ({ pattern }) => {
    expect(listItems(checklist)).toContainEqual(expect.stringMatching(pattern));
  });

  // Spec Verification line: "new items run the snippet ... by hand under PowerShell, cmd and Git Bash". The items
  // are plural and no line says one item holds all three shells, so each shell is looked for in the checklist
  // section of the status line snippet.
  it.each([
    { shell: 'PowerShell', pattern: /powershell/i },
    { shell: 'cmd', pattern: /\bcmd\b/i },
    { shell: 'Git Bash', pattern: /git bash/i },
  ])('names $shell in the status line snippet section of the checklist', ({ pattern }) => {
    expect(sectionsUnder(checklist, /status ?line|snippet/i)).toContainEqual(expect.stringMatching(pattern));
  });
});
