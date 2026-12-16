import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Ticket #46, criteria 9 and 10: spec Behaviour 50 (the architecture document names the plan usage run as
// the second place cachewise starts a process, beside the PowerShell step) and the Verification line (the
// Windows checklist gains a Check plan usage item; the technical constraint leaves claude.exe and the
// claude.cmd step through cmd.exe to that checklist). The documents are the software under test, so they
// are read as text, as projectDocs.test.ts reads them; markers are the names the ticket uses, matched
// case-insensitively (ledger Rulings 8 and 9).

const ROOT = new URL('../../', import.meta.url);

const architecture = readFileSync(fileURLToPath(new URL('docs/ARCHITECTURE.md', ROOT)), 'utf8');
const checklist = readFileSync(fileURLToPath(new URL('docs/WINDOWS_CHECKLIST.md', ROOT)), 'utf8');

function paragraphs(text: string): string[] {
  return text.split(/\n\s*\n/).map((paragraph) => paragraph.replace(/\s+/g, ' ').trim());
}

/** From the first line naming Check plan usage to the next Markdown heading (Ruling 9). */
function planUsageItem(text: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /check plan usage/i.test(line));
  if (start < 0) return '';
  const end = lines.findIndex((line, i) => i > start && /^#{1,6}\s/.test(line));
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
}

describe('architecture document', () => {
  it('names the plan usage run beside the PowerShell step as a place cachewise starts a process', () => {
    expect(paragraphs(architecture)).toContainEqual(expect.stringMatching(/^(?=.*plan usage)(?=.*powershell)(?=.*\bprocess(es)?\b)/i));
  });
});

describe('Windows checklist', () => {
  it('has an item for Check plan usage', () => {
    expect(checklist.split('\n')).toContainEqual(expect.stringMatching(/^\s*([-*+]|\d+[.)])\s.*check plan usage/i));
  });

  const markers: { marker: string; pattern: RegExp }[] = [
    { marker: 'claude.exe', pattern: /claude\.exe/i },
    { marker: 'claude.cmd', pattern: /claude\.cmd/i },
    { marker: 'the session line', pattern: /\bsession\b/i },
    { marker: 'the week lines', pattern: /\bweek/i },
  ];

  it.each(markers)('names $marker in the Check plan usage item', ({ pattern }) => {
    expect(planUsageItem(checklist)).toMatch(pattern);
  });
});
