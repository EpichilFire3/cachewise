import type { QueryKey } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { layoutStrip, markFacts, stripMarks, type StripMark } from '../core/turnStrip';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { TurnStrip } from '../ui/components/TurnStrip';
import { inMode, type Mode, squash, tableText, triggersIn, unread, workingsIn } from './chartTipsRig';
import { installedPage } from './copyRewriteFixtures';
import { elOf, settle } from './detailsRig';
import { type ModePage, restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, FakeElement, focusOnto, pressKey } from './fakePage';
import { assistant, detailPath, getJson, HOUR, humanPrompt, jsonl, loadFixture, MODEL, oneSession, onlyId, removeTempDirs, T0, type Files, type Usage } from './jsonl';
import { MIN, req, session, times, workingSession } from './replayFixtures';
import { PRICED, requestLine } from './rewriteTotalsFixtures';
import { detailMarkup, renderSeeded } from './screens';
import { unlabelled } from './sessionPageRig';
import { said } from './statementText';
import { attrOf, bothSheets, declared, elementOf, rulesCovering, unconditional } from './theme';
import { customTitle } from './titles';
import { openingRow } from './turnStripRig';

// Spec e4-replay-and-session-pages Behaviour 27 to 30, 34 and 35 and Failure 44, and spec ui-declutter-and-cache-actions
// Behaviour 51 and 52, on the strip's markup and on the session page, in both display modes. A mark is an element with data-tip, what ChartTips spreads onto each
// mark (ledger Ruling S1). Pages are mounted on the fake page of displayModeRig.ts. That page has no
// scrollIntoView and no animation frame, which a browser has, so both are added here (Ruling S2).

beforeEach(() => {
  Object.assign(FakeElement.prototype, { scrollIntoView: () => undefined });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    setImmediate(() => callback(0));
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});

afterEach(async () => {
  Reflect.deleteProperty(FakeElement.prototype, 'scrollIntoView');
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const NOW = T0 + 48 * HOUR;

const stripMarkup = (marks: StripMark[]): string => renderSeeded([], createElement(TurnStrip, { marks, onPress: () => undefined }), NOW);

const markCount = (markup: string): number => [...markup.matchAll(/\sdata-tip="/g)].length;

const marksIn = (page: ModePage): FakeElement[] => elementsIn(page.root).filter((element) => element.hasAttribute('data-tip'));

/** The strip loaded with the page's modules, as inMode needs. */
const strip = (marks: StripMark[]) => async (): Promise<ReactElement> => {
  const { TurnStrip: Loaded } = await import('../ui/components/TurnStrip');
  return createElement(Loaded, { marks, onPress: () => undefined });
};

/** A first write, an expiry rewrite 7 minutes later and a warm read. */
const threeMarks = (): StripMark[] =>
  stripMarks(session([req('msg_1', T0, { write5m: 40_000 }), req('msg_2', T0 + 7 * MIN, { write5m: 40_000 }), req('msg_3', T0 + 8 * MIN, { read: 40_000 })]));

describe('the drawn strip', () => {
  it('draws one mark per request', () => {
    expect(markCount(stripMarkup(threeMarks()))).toBe(3);
  });

  it('draws one mark for a session with one request', () => {
    expect(markCount(stripMarkup(stripMarks(session([req('msg_1', T0, { write5m: 40_000 })]))))).toBe(1);
  });

  it('draws nothing for no marks', () => {
    expect(stripMarkup([])).toBe('');
  });

  // Each strip is one request with no gap, so only its badge can change what is drawn. Classes, colours and
  // positions along the strip are left out: what is compared is the shape.
  it('gives a warm, a cold and an uncached mark three different shapes', () => {
    const usages: Usage[] = [{ read: 40_000 }, { write5m: 40_000 }, { input: 10 }];
    const strips = usages.map((usage) => stripMarks(session([req('msg_1', T0, usage)])));

    const shapes = strips.map((marks) =>
      [...stripMarkup(marks).matchAll(/<(?:rect|circle|ellipse|line|path|polygon|polyline|use|g|svg)\b[^>]*>/g)]
        .map(([tag]) => [elementOf(tag).tag, ...['width', 'height', 'r', 'rx', 'ry', 'y', 'y1', 'y2', 'cy', 'd', 'points', 'href'].map((name) => attrOf(tag, name) ?? '')].join(' '))
        .join('\n'),
    );

    expect({ badges: strips.map((marks) => marks[0]?.request.badge), shapes: new Set(shapes).size }).toEqual({ badges: ['warm', 'cold', 'uncached'], shapes: 3 });
  });

  it('writes the length of a gap longer than 10 minutes', () => {
    expect(said(stripMarkup(stripMarks(workingSession([MIN, 25 * MIN]))))).toMatch(/\b25[ -]?min/);
  });

  it('writes the tokens of a rewrite in the compact form', () => {
    expect(said(stripMarkup(threeMarks()))).toMatch(/\b40k/);
  });

  it('says in its caption that gaps are drawn from 1 to 10 minutes', () => {
    const text = said(stripMarkup(threeMarks()));

    expect({ least: /\b(?:1|one|a)[ -]min/.test(text), most: /\b(?:10|ten)[ -]min/.test(text) }).toEqual({ least: true, most: true });
  });

  // Round 3 item 1: the only gap of this strip longer than 10 minutes comes before the mark that opens its second row.
  it('writes the length of a long gap before a mark that opens a row', () => {
    expect(said(stripMarkup(openingRow(25 * MIN)))).toMatch(/\b25[ -]?min/);
  });

  // Round 3 item 6: the first mark is cold and the lead's Re-reads does not count it.
  it('says in its caption that the first request starts cold', () => {
    expect(said(stripMarkup(threeMarks()))).toMatch(/\bfirst request\b[^.]*\bcold\b/);
  });

  // Spec ui-declutter-and-cache-actions Behaviour 51: "the turn strip with a caption of at most 25 words". The bundle gives
  // no hook for the caption, so every paragraph and figcaption of the strip is held to the bound.
  it('has a caption of at most 25 words', () => {
    const captions = [...stripMarkup(threeMarks()).matchAll(/<(p|figcaption)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => said(m[2] ?? ''));

    const words = captions.map((text) => text.split(/\s+/).filter((word) => word !== '').length);
    expect({ drawn: captions.length > 0, over: words.filter((count) => count > 25) }).toEqual({ drawn: true, over: [] });
  });

  // Behaviour 35, as far as markup and stylesheet show it: no scrolling wrapper, no least width, no wide drawing.
  it('has no scrolling wrapper and no drawing wider than a panel of 390', () => {
    const markup = stripMarkup(stripMarks(workingSession(times(40, 10 * MIN))));

    const drawings = markup.match(/<svg\b[^>]*>/g) ?? [];
    const leastWidths = drawings.map((tag) => declared(rulesCovering(elementOf(tag), undefined, unconditional, bothSheets), ['min-width']).at(-1) ?? '0');
    expect({
      drawn: drawings.length > 0,
      scrolls: /class="(?:[^"]*\s)?scroll(?:\s[^"]*)?"/.test(markup),
      least: leastWidths.filter((width) => !['0', 'auto', '0px'].includes(width)),
      wide: drawings.map((tag) => attrOf(tag, 'width') ?? '100%').filter((width) => !width.endsWith('%') && Number.parseFloat(width) > 390),
    }).toEqual({ drawn: true, scrolls: false, least: [], wide: [] });
  });
});

// Round 3 item 5. The bundle gives no hook for the legend and the caption may use its words too, so a key is read as
// gone when its word is printed fewer times than on a strip with all three kinds. Every strip opens with the same
// warm request, so what the caption says of the first request is the same on each.
describe("the strip's legend", () => {
  const KINDS = ['warm', 'cold', 'uncached'];
  const ALL: Usage[] = [{ read: 40_000 }, { write5m: 40_000 }, { input: 10 }];

  const marksOf = (usages: Usage[]): StripMark[] => stripMarks(session(usages.map((usage, k) => req(`msg_${k}`, T0 + k * MIN, usage))));

  /** How many times the strip prints the word of each kind. */
  const printed = (usages: Usage[]): number[] => {
    const text = said(stripMarkup(marksOf(usages)));
    return KINDS.map((kind) => [...text.matchAll(new RegExp(`\\b${kind}\\b`, 'g'))].length);
  };

  it('names the three kinds of mark where all are drawn', () => {
    expect(printed(ALL).map((count) => count > 0)).toEqual([true, true, true]);
  });

  const partial: { what: string; usages: Usage[]; badges: string[]; gone: string[] }[] = [
    { what: 'no uncached key for a strip with no uncached request', usages: [{ read: 40_000 }, { write5m: 40_000 }], badges: ['warm', 'cold'], gone: ['uncached'] },
    { what: 'the warm key alone for a strip of warm requests', usages: [{ read: 40_000 }, { read: 40_000 }], badges: ['warm', 'warm'], gone: ['cold', 'uncached'] },
  ];

  it.each(partial)('has $what', ({ usages, badges, gone }) => {
    const all = printed(ALL);

    const own = printed(usages);

    expect({ badges: marksOf(usages).map((mark) => mark.request.badge), gone: KINDS.filter((_, k) => (own[k] ?? 0) < (all[k] ?? 0)) }).toEqual({ badges, gone });
  });
});

describe('a strip of many rows', () => {
  const long = (): StripMark[] => stripMarks(workingSession(times(250, 10 * MIN)));

  /** How many marks the first 8 rows of the strip hold. */
  const inEight = (marks: StripMark[]): number =>
    layoutStrip(marks)
      .slice(0, 8)
      .reduce((sum, row) => sum + row.marks.length, 0);

  it('shows 8 rows, then the Show all control', () => {
    const marks = long();

    const markup = stripMarkup(marks);

    expect({ longer: layoutStrip(marks).length > 8, shown: markCount(markup), control: said(markup).includes('show all') }).toEqual({ longer: true, shown: inEight(marks), control: true });
  });

  const bounds: { what: string; extra: number; rows: number; control: boolean }[] = [
    { what: 'no control for 8 rows', extra: 0, rows: 8, control: false },
    { what: 'the control for one mark on a ninth row', extra: 1, rows: 9, control: true },
  ];

  it.each(bounds)('shows $what', ({ extra, rows, control }) => {
    const marks = long();
    const cut = marks.slice(0, inEight(marks) + extra);

    const markup = stripMarkup(cut);

    expect({ rows: layoutStrip(cut).length, shown: markCount(markup), control: said(markup).includes('show all') }).toEqual({ rows, shown: inEight(marks), control });
  });

  it('shows every mark after Show all is pressed', async () => {
    const drawn = await inMode('regular', strip(long()), async (page) => {
      await page.pressSaying('show all');
      return marksIn(page).length;
    });

    expect(drawn).toBe(251);
  });
});

// Spec ui-declutter-and-cache-actions Behaviour 6 and 7: a tooltip holds the exact count behind a rounded figure, and the
// dollar range when there is one, and nothing else. The one figure this strip writes is its rewrite's 40K, at the
// second mark; what the other two marks open, if anything, is held to the same form.
describe('what a mark shows', () => {
  const TOOLTIP = /^[\d,]+ tokens\.(?: \$[\d.,]+ to \$[\d.,]+\.)?$/;

  it("opens a rewrite's exact count, and nothing but a count and a range, on hover of a mark in Regular", async () => {
    const opened = await inMode('regular', strip(threeMarks()), (page) => workingsIn(page.root));

    const texts = opened.flatMap((text) => (text === null || text.trim() === '' ? [] : [text.trim()]));
    expect({ rewrite: texts.some((text) => text.startsWith('40,000 tokens.')), other: texts.filter((text) => !TOOLTIP.test(text)) }).toEqual({ rewrite: true, other: [] });
  });

  it('opens on keyboard focus in Regular', async () => {
    const shown = await inMode('regular', strip(threeMarks()), async (page) => {
      const rewrite = marksIn(page)[1];
      const trigger = triggersIn(page.root).find(({ element }) => element === rewrite);
      if (trigger === undefined) throw new Error("the strip's rewrite is not tied to a popover");
      focusOnto(trigger.element);
      await settle();
      return { open: trigger.popover.matches(':popover-open'), text: trigger.popover.textContent.trim() };
    });

    expect(shown).toEqual({ open: true, text: expect.stringMatching(/^40,000 tokens\./) });
  });

  it("prints in the chart's values table in Accessible", async () => {
    const lines = threeMarks().flatMap((mark) => markFacts(mark).split('\n'));

    expect(await inMode('accessible', strip(threeMarks()), (page) => unread(page.root, lines))).toEqual([]);
  });
});

const pageFiles = (title: string, ...lines: string[]): Files => ({ 'proj-a/sess-1.jsonl': jsonl(customTitle(title, 'sess-1'), ...lines) });

describe('the session page', () => {
  async function markupOf(files: Files): Promise<string> {
    const loaded = await loadFixture(files);
    return detailMarkup(loaded, onlyId(loaded), NOW);
  }

  const coldOnce = (): Files =>
    pageFiles(
      'Cold study qx',
      assistant({ id: 'msg_1', at: T0, stop: 'end_turn', model: PRICED, usage: { write5m: 38_355 } }),
      humanPrompt(T0 + 7 * MIN),
      requestLine('msg_2', T0 + 8 * MIN, { write5m: 38_355 }, PRICED),
    );

  // 38,355 tokens at a 5-minute write price of 2.5 less a read price of 0.1 per million: 0.092. The shipped price is not
  // confirmed, and Regular prints no range (spec ui-declutter-and-cache-actions Behaviour 3).
  it('says in its lead how often the session re-read, after which break, how much and at what cost', async () => {
    expect(unlabelled(await markupOf(coldOnce()), { 're-reads': '1', 'costliest break': '7 min', 'tokens re-read': '38k', 'extra cost': '~$0.09' })).toEqual([]);
  });

  // Spec ui-declutter-and-cache-actions Behaviour 51 gives the order: the breadcrumb "All sessions / <name>", the header,
  // the lead, the turn strip; the Requests table (Behaviour 52) follows.
  it('opens with the breadcrumb, then the lead, then the strip, then its tables', async () => {
    const markup = await markupOf(coldOnce());

    const crumb = markup.search(/All sessions/);
    const after = [/Cold study qx/, /Costliest break/, /\sdata-tip="/, /<table\b/].map((marker) => {
      const at = markup.slice(Math.max(crumb, 0)).search(marker);
      return at < 0 ? at : at + crumb;
    });
    const places = [crumb, ...after];
    expect({ found: places.every((place) => place >= 0), ordered: [...places].sort((a, b) => a - b) }).toEqual({ found: true, ordered: places });
  });

  it('draws no strip for a session with no request', async () => {
    expect(markCount(await markupOf(pageFiles('Notes only', humanPrompt(T0))))).toBe(0);
  });
});

// Every request after the first reads 100,000 and request k (0 first) has 1,000 x (k + 1) uncached tokens, so it totals
// 101,000 + 1,000 x k, a count that stays its own once rounded: 104K, in full 104,000. The two requests the tests
// press, k = 3 of 5 and k = 204 of 210, total what no other row holds in any column.
const totalOf = (k: number, mode: Mode = 'regular'): string => `${101 + k}${mode === 'regular' ? 'K' : ',000'}`;

const working = (count: number): Files =>
  oneSession(
    ...Array.from({ length: count }, (_, k) => {
      const input = 1_000 * (k + 1);
      return requestLine(`msg_${k}`, T0 + k * 10 * MIN, k === 0 ? { write1h: 100_000, input } : { read: 100_000, input }, MODEL);
    }),
  );

const ADDRESS = 'http://127.0.0.1:4179/#/sessions/sess-1';

/** The page's address, held as a browser holds it: a new hash or a history call changes it. */
function fakeAddress(): { hash: string; href: string } {
  const address = { hash: '#/sessions/sess-1', href: ADDRESS, origin: 'http://127.0.0.1:4179', pathname: '/', search: '' };
  const move = (_state: unknown, _title: string, url?: string | URL | null): void => {
    if (url !== undefined && url !== null) address.href = String(url);
  };
  vi.stubGlobal('location', address);
  vi.stubGlobal('history', { state: null, length: 1, pushState: move, replaceState: move });
  return address;
}

/** The session page of the files mounted in the mode, read and unmounted. */
async function onPage<T>(files: Files, mode: Mode, read: (page: ModePage) => Promise<T>): Promise<T> {
  const loaded = await loadFixture(files);
  const id = onlyId(loaded);
  const data: [QueryKey, unknown][] = [
    [['sessions'], await getJson<SessionsResponse>(loaded.app, '/api/sessions')],
    [['sessions', id], await getJson<SessionDetailResponse>(loaded.app, detailPath(id))],
  ];
  const build = async (): Promise<ReactElement> => {
    const { SessionDetail } = await import('../ui/screens/SessionDetail');
    return createElement(SessionDetail, { id });
  };
  return inMode(mode, build, read, data);
}

function markAt(page: ModePage, index: number): FakeElement {
  const mark = marksIn(page)[index];
  if (mark === undefined) throw new Error(`the page has no mark number ${index + 1}`);
  return mark;
}

type Press = (mark: FakeElement) => void;

const byKey =
  (key: string): Press =>
  (mark) => {
    focusOnto(mark);
    pressKey(installedPage(), key);
  };

const click: Press = (mark) => clickOn(mark);

/** The element with the focus: its tag and whether its text holds the request's total. */
function focused(total: string): { tag: string; holds: boolean } {
  const element = installedPage().activeElement;
  return { tag: element.nodeName, holds: element.textContent.includes(total) };
}

/** A compound selector with no state, or with :focus alone: what holds for a focused row however it was focused. */
const whenFocused = (compound: string): boolean => !compound.replace(/:focus(?![\w-])/g, '').includes(':');

describe('a pressed mark', () => {
  const presses: { how: string; press: Press }[] = [
    { how: 'a click', press: click },
    { how: 'Enter', press: byKey('Enter') },
    { how: 'Space', press: byKey(' ') },
  ];

  // 210 requests 10 minutes apart are more than 8 rows, so the strip is opened first; request 204 is the 205th, past the
  // first page of 25 rows (spec ui-declutter-and-cache-actions Behaviour 52).
  it.each(presses)('turns the Requests table to the page of the 205th request and focuses its row on $how', async ({ press }) => {
    const seen = await onPage(working(210), 'regular', async (page) => {
      await page.pressSaying('show all');
      const before = tableText(page.root).includes(squash(totalOf(204)));
      press(markAt(page, 204));
      await settle();
      return { before, after: tableText(page.root).includes(squash(totalOf(204))), focus: focused(totalOf(204)) };
    });

    expect(seen).toEqual({ before: false, after: true, focus: { tag: 'TR', holds: true } });
  }, 20_000);

  const modes: { mode: Mode }[] = [{ mode: 'regular' }, { mode: 'accessible' }];

  it.each(modes)('focuses the row of a request already listed in $mode', async ({ mode }) => {
    const focus = await onPage(working(5), mode, async (page) => {
      clickOn(markAt(page, 3));
      await settle();
      return focused(totalOf(3, mode));
    });

    expect(focus).toEqual({ tag: 'TR', holds: true });
  });

  it('outlines the row it focuses, whether the press was by pointer or keyboard', async () => {
    const outlines = await onPage(working(5), 'regular', async (page) => {
      clickOn(markAt(page, 3));
      await settle();
      const row = installedPage().activeElement;
      return row instanceof FakeElement && row.nodeName === 'TR' ? declared(rulesCovering(elOf(row), whenFocused, unconditional, bothSheets), ['outline', 'outline-style']) : [];
    });

    expect(outlines.filter((value) => !/^(?:none|0)\b/.test(value))).not.toEqual([]);
  });

  it("leaves the page's address as it was", async () => {
    const address = fakeAddress();

    const focus = await onPage(working(5), 'regular', async (page) => {
      clickOn(markAt(page, 3));
      await settle();
      return focused(totalOf(3)).tag;
    });

    expect({ focus, hash: address.hash, href: address.href }).toEqual({ focus: 'TR', hash: '#/sessions/sess-1', href: ADDRESS });
  });
});
