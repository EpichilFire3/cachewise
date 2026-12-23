import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveCard as Card } from '../core/live';
import { stubMotion } from './conceptRig';
import { norm } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';
import { headings } from './homeRig';
import { SEC, T0 } from './jsonl';
import { MIN } from './replayFixtures';
import { liveResponse, WAITING } from './shellFixtures';
import { bothSheets, compoundCovers, type El, elementWithValues, openAncestors, splitTop, words } from './theme';

// Spec e6-live-card Behaviour 14, 21 to 23 (ticket #82): Live mounted on the fake page of displayModeRig.ts with the
// clock and the timers faked, so the tab's one-second tick runs; the live state is seeded and no server answers.
// WAITING (shellFixtures.ts) waits since T0 on a 1-hour window, which ends at END. Motion is read from styles.css and
// shell.css (theme.ts) for each element the screen draws above the panel "Across your sessions": a rule covers an
// element when its last compound covers it and every compound before it covers one of its ancestors (ledger Ruling),
// the element with class shell holding data-mode as the shell gives it.

const END = T0 + 60 * MIN;

const pages: ModePage[] = [];

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

interface Setting {
  mode: 'regular' | 'accessible';
  reduced: boolean;
}

const REGULAR: Setting = { mode: 'regular', reduced: false };

interface LivePage {
  page: ModePage;
  /** Lets the clock and the timers run. */
  pass: (ms: number) => Promise<void>;
}

/** Runs the timers React Query delivers its notices on, and lets React draw, as continueRig.ts drains. */
async function drain(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await vi.advanceTimersByTimeAsync(10);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** Live over a live state made at `madeAt` holding `cards`, mounted at `now` in the setting. */
async function openLive(cards: Card[], madeAt: number, now: number, setting: Setting = REGULAR): Promise<LivePage> {
  const build = async (): Promise<ReactElement> => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now });
    stubMotion(setting.reduced);
    const { setDisplayMode } = await import('../ui/lib/displayMode');
    setDisplayMode(setting.mode);
    const { Live } = await import('../ui/screens/Live');
    return createElement(Live);
  };
  const page = await openMode({ kind: 'working' }, build, now, [[['live'], { ...liveResponse(cards), now: madeAt }]]);
  pages.push(page);
  await drain();
  return {
    page,
    pass: async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
      await drain();
    },
  };
}

// Reading motion from the stylesheets.

const STATE = /:(?:hover|focus-within|focus-visible|focus|active)(?![\w-])/;

/** The compounds of a selector, split at its combinators outside brackets and parentheses. */
function compoundsOf(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of selector.trim()) {
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (depth === 0 && /[\s>+~]/.test(ch)) {
      if (current !== '') out.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current !== '') out.push(current);
  return out;
}

function selects(selector: string, el: El, ancestors: El[]): boolean {
  const parts = compoundsOf(selector);
  const last = parts.pop() ?? '';
  return !STATE.test(selector) && compoundCovers(last, el) && parts.every((part) => ancestors.some((a) => compoundCovers(part, a)));
}

function mediaApplies(media: string | null, reduced: boolean): boolean {
  if (media === null) return true;
  if (/prefers-reduced-motion\s*:\s*reduce/.test(media)) return reduced;
  if (/prefers-reduced-motion\s*:\s*no-preference/.test(media)) return !reduced;
  return !/\bprint\b/.test(media);
}

/** A time of at most 0.01ms: motion that does not move. */
function still(value: string): boolean {
  const time = /^([\d.]+)(ms|s)$/.exec(value.trim());
  return time !== null && Number(time[1]) * (time[2] === 's' ? 1000 : 1) <= 0.01;
}

type Kind = 'animation' | 'transition';

function moves(decls: [string, string][], kind: Kind): boolean {
  return decls.some(([prop, value]) => {
    const parts = words(value);
    if (prop === `${kind}-name` || prop === `${kind}-property`) return !parts.includes('none');
    if (prop !== kind || parts.includes('none')) return false;
    // A shorthand with no time is still counted as moving: the reading leans to finding motion.
    const times = parts.filter((part) => /^[\d.]+m?s$/.test(part));
    return times.length === 0 || times.some((time) => !still(time));
  });
}

function off(decls: [string, string][], kind: Kind): boolean {
  return decls.some(([prop, value]) => {
    const parts = words(value);
    if (prop === kind) return parts.includes('none') || parts.some(still);
    if (prop === `${kind}-name` || prop === `${kind}-property`) return parts.includes('none');
    if (prop === `${kind}-duration`) return splitTop(value, ',').every(still);
    return false;
  });
}

interface Drawn {
  /** Tag and classes, for a readable failure. */
  name: string;
  inMeter: boolean;
  /** The kinds of motion the stylesheets leave on for it in the setting. */
  moving: Kind[];
}

/** Every element drawn above the panel Across your sessions, with the motion left on for it. */
function drawn(markup: string, setting: Setting): Drawn[] {
  const end = headings(markup).find((h) => h.text === 'across your sessions')?.from ?? markup.length;
  const outer = [elementWithValues('<html>'), elementWithValues('<body>'), elementWithValues(`<div class="shell" data-mode="${setting.mode}">`)];
  const sheets = bothSheets.filter((rule) => mediaApplies(rule.media, setting.reduced));
  return [...markup.slice(0, end).matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].map((m) => {
    const el = elementWithValues(m[0]);
    const ancestors = [...outer, ...openAncestors(markup, m.index ?? 0, elementWithValues)];
    const covering = sheets.filter((rule) => rule.selectors.some((s) => selects(s, el, ancestors)));
    const kinds: Kind[] = ['animation', 'transition'];
    return {
      name: [el.tag, ...el.classes].join('.'),
      inMeter: el.values?.['role'] === 'meter' || ancestors.some((a) => a.values?.['role'] === 'meter'),
      moving: kinds.filter((kind) => covering.some((rule) => moves(rule.decls, kind)) && !covering.some((rule) => off(rule.decls, kind))),
    };
  });
}

describe('a card moving to the group', () => {
  // The live state was made two seconds before the window ended; the page opens half a second before it ends.
  it('keeps its Details fold open', async () => {
    const live = await openLive([WAITING], END - 2 * SEC, END - SEC / 2);
    const fold = () => elementsIn(live.page.root).find((e) => e.nodeName === 'DETAILS' && elementsIn(e).some((s) => s.nodeName === 'SUMMARY' && norm(s.textContent) === 'details'));
    const opened = fold();
    opened?.setAttribute('open', '');
    Object.assign(opened ?? {}, { open: true });
    opened?.fire('toggle', undefined, { bubbles: false });
    await drain();

    await live.pass(SEC);

    expect({ inGroup: headings(live.page.markup()).some((h) => h.text === 'just went cold'), open: fold()?.hasAttribute('open') }).toEqual({ inGroup: true, open: true });
  });
});

describe('motion as the window ends', () => {
  it('moves the meter in the second the window ends', async () => {
    const live = await openLive([WAITING], END - 2 * SEC, END - SEC / 2);

    await live.pass(SEC);

    expect(drawn(live.page.markup(), REGULAR).filter((d) => d.inMeter && d.moving.length > 0).length).toBeGreaterThan(0);
  });

  // Behaviour 22: the chip fades from the warm colour to the cold one; a transition on the chip was rejected.
  it('animates an element outside the meter in the second the window ends', async () => {
    const live = await openLive([WAITING], END - 2 * SEC, END - SEC / 2);

    await live.pass(SEC);

    expect(drawn(live.page.markup(), REGULAR).filter((d) => !d.inMeter && d.moving.includes('animation')).length).toBeGreaterThan(0);
  });

  it('animates nothing on a card already cold when the page opened', async () => {
    const live = await openLive([WAITING], END - 2 * SEC, END + MIN);

    expect(drawn(live.page.markup(), REGULAR).filter((d) => d.moving.includes('animation')).map((d) => d.name)).toEqual([]);
  });
});

describe('motion off', () => {
  const DUE = T0 + 8 * MIN;
  // Behaviour 23 names both settings for the motion of 21 (the fuse) and 22 (the end of the window).
  const rows: { name: string; setting: Setting; cards: Card[]; madeAt: number; opens: number }[] = [
    { name: 'in Accessible as the window ends', setting: { mode: 'accessible', reduced: false }, cards: [WAITING], madeAt: END - 2 * SEC, opens: END - SEC / 2 },
    { name: 'under reduced motion as the window ends', setting: { mode: 'regular', reduced: true }, cards: [WAITING], madeAt: END - 2 * SEC, opens: END - SEC / 2 },
    { name: 'in Accessible while the fuse burns', setting: { mode: 'accessible', reduced: false }, cards: [{ ...WAITING, notifyDue: DUE }], madeAt: T0 + 3 * MIN, opens: T0 + 4 * MIN - SEC / 2 },
    { name: 'under reduced motion while the fuse burns', setting: { mode: 'regular', reduced: true }, cards: [{ ...WAITING, notifyDue: DUE }], madeAt: T0 + 3 * MIN, opens: T0 + 4 * MIN - SEC / 2 },
  ];

  it.each(rows)('moves nothing $name', async ({ setting, cards, madeAt, opens }) => {
    const live = await openLive(cards, madeAt, opens, setting);

    await live.pass(SEC);

    expect(drawn(live.page.markup(), setting).filter((d) => d.moving.length > 0).map((d) => `${d.name} ${d.moving.join(',')}`)).toEqual([]);
  });
});
