import { describe, expect, it } from 'vitest';
import { createWindowsChannel, type Attempt } from '../server/windowsNotify';
import { cannotStart, exits, fakePowerShell, TOAST } from './fakePowerShell';
import { readPng } from './png';

// Ticket #28, Behaviour 15, 18 and 19 and the constraint on foreign text, at the Windows channel: what it
// hands to PowerShell and how it reads the answer. PowerShell is the fake of fakePowerShell.ts. What the
// script itself does on Windows (writing the entry, showing the toast) is outside what a fake can observe.

describe('text handed to PowerShell', () => {
  const hostile: { name: string; text: string }[] = [
    { name: 'quotes', text: `Say "hi" and 'bye'; '@ "@` },
    { name: 'dollar signs', text: '$(Remove-Item x) $env:USERPROFILE $y' },
    { name: 'backticks', text: 'run `whoami` `n `0' },
    { name: 'angle brackets', text: '</text><action content="x"/> <b>&amp;' },
    { name: 'line breaks', text: 'one\ntwo\r\nthree' },
    { name: 'characters outside ASCII', text: 'étude 研究 \u{1F525}' },
  ];

  // The same command text for two different titles: nothing of a title is in it, in any encoding.
  it.each(hostile)('passes a title with $name as data, leaving the command text unchanged', async ({ text }) => {
    const shell = fakePowerShell();
    const channel = createWindowsChannel(shell.run);

    await channel.send(TOAST);
    await channel.send({ ...TOAST, title: text, body: text });

    expect({
      texts: shell.sends.map((s) => [s.title, s.body]),
      commandTexts: new Set(shell.scripts).size,
    }).toEqual({
      texts: [
        ['Compaction study', '10 minutes left before cold'],
        [text, text],
      ],
      commandTexts: 1,
    });
  });
});

describe('what a send came to', () => {
  const answers: { name: string; answer: ReturnType<typeof exits>; attempt: Attempt }[] = [
    { name: 'delivered when PowerShell exits 0', answer: exits(0), attempt: { ok: true } },
    { name: 'PowerShell not found when it cannot start', answer: cannotStart, attempt: { ok: false, reason: 'PowerShell not found' } },
    { name: 'a failed registration when it exits 3', answer: exits(3), attempt: { ok: false, reason: 'registering failed' } },
    { name: 'a failed send when it exits 1', answer: exits(1), attempt: { ok: false, reason: 'sending failed' } },
  ];

  it.each(answers)('is $name', async ({ answer, attempt }) => {
    const channel = createWindowsChannel(fakePowerShell({ send: answer }).run);

    expect(await channel.send(TOAST)).toEqual(attempt);
  });
});

describe('sender name and icon', () => {
  it('names cachewise, and never Claude, in the command text of a send', async () => {
    const shell = fakePowerShell();

    await createWindowsChannel(shell.run).send(TOAST);

    expect(shell.scripts.map((s) => ({ cachewise: s.includes('cachewise'), claude: /claude/i.test(s) }))).toEqual([
      { cachewise: true, claude: false },
    ]);
  });

  // The colours are the page icon's (pageIcon.test.ts). A later send must be able to write a missing icon file again.
  it('hands over the square five-colour ramp icon with the first send and a later one', async () => {
    const shell = fakePowerShell();
    const channel = createWindowsChannel(shell.run);

    await channel.send(TOAST);
    await channel.send(TOAST);

    const icons = shell.sends.map((s) => readPng(Buffer.from(s.icon, 'base64')));
    const ramp = ['#2b2a6b', '#7a2a8f', '#c43a6e', '#ec7a2c', '#f6c443'];
    expect(icons.map((icon) => ({ square: icon.width === icon.height, missing: ramp.filter((c) => !icon.colours.has(c)) }))).toEqual([
      { square: true, missing: [] },
      { square: true, missing: [] },
    ]);
  });
});

// Windows replaces a notification by one with the same tag, so the tag decides which one a send replaces.
describe('the tag of a notification', () => {
  it('is the same for a second notify of the session, which replaces the first', async () => {
    const shell = fakePowerShell();
    const channel = createWindowsChannel(shell.run);

    await channel.send(TOAST);
    await channel.send({ ...TOAST, body: 'cold since Sat 5 Dec 10:00' });

    const [first, second] = shell.sends;
    expect(first?.tag).toMatch(/./);
    expect(second?.tag).toBe(first?.tag);
  });

  it("differs between sessions, so one session's notify leaves the other's in place", async () => {
    const shell = fakePowerShell();
    const channel = createWindowsChannel(shell.run);

    await channel.send(TOAST);
    await channel.send({ ...TOAST, sessionId: 'sess-2' });

    expect(new Set(shell.sends.map((s) => s.tag)).size).toBe(2);
  });
});
