import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipboardTakes } from './continueRig';
import { elementsNamed, WIDE } from './controlRig';
import { COL, copyFixture, tableOf } from './copyRewriteFixtures';
import { namesOf, restoreStorage } from './displayModeRig';
import { elementsIn, type FakeElement } from './fakePage';
import { compaction, oneSession, removeTempDirs, SEC, T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN, req, session } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { hovers, textIn } from './screens';
import { controlsNamed, COPY, onSessionPage, pressNamed, TECHNICAL, topText, unlabelled, viewMarkup } from './sessionPageRig';
import { readAt } from './widthRig';

// The names on a session's page: spec ui-declutter-and-cache-actions Behaviour 93 (the note on the summarising call) and 95
// (the value Model, the heading "Helper runs", the copy button and the copied table's cause column).

afterEach(async () => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

describe('the note on the summarising call', () => {
  const NOTE = /\bcall\b[^.;]{0,20}\bnot in the log\b/;

  it('says the summarising call is not in the log only while the technical columns are shown', async () => {
    const files = oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), compaction(T0 + 30 * SEC), requestLine('msg_2', T0 + MIN, { write5m: 30_000 }));

    const seen = await onSessionPage(files, async (page) => {
      const isNoted = (): boolean => [textOf(page.markup()), ...hovers(page.markup()).map((hover) => hover.toLowerCase())].some((text) => NOTE.test(text));
      const before = isNoted();
      await pressNamed(page.root, TECHNICAL);
      return { before, shown: isNoted() };
    });

    expect(seen).toEqual({ before: false, shown: true });
  });
});

describe("the header of a session's page", () => {
  it('has the model as a fifth labelled value after Project, Requests, Tokens and Cost', () => {
    const markup = viewMarkup(session([req('msg_1', T0, { write5m: 40_000 })]));

    const text = topText(markup);
    const places = ['project', 'requests', 'tokens', 'cost', 'model'].map((label) => text.search(new RegExp(`\\b${label}\\b`)));
    expect({ unlabelled: unlabelled(markup, { model: 'model-r' }), missing: places.filter((at) => at < 0), places }).toEqual({
      unlabelled: [],
      missing: [],
      places: [...places].sort((a, b) => a - b),
    });
  });
});

describe('the delegated conversations', () => {
  it('heads the delegated conversations Helper runs', () => {
    const markup = viewMarkup(session([req('msg_1', T0, { write5m: 40_000 })], [[req('msg_r1', T0 + MIN, { write5m: 20_000 })]]));

    const headings = elementsNamed(markup, ['h2', 'h3', 'h4', 'summary']).map(({ whole }) => textIn(whole));
    expect([...new Set(headings.filter((heading) => /helper|subagent|delegated/i.test(heading)))]).toEqual(['Helper runs']);
  });
});

/** Whether the element draws an SVG, built as an element or set as text: the fake page keeps innerHTML as a plain string. */
const drawsIcon = (element: FakeElement): boolean => {
  const inner: unknown = Reflect.get(element, 'innerHTML');
  return element.nodeName.toLowerCase() === 'svg' || (typeof inner === 'string' && /<svg\b/i.test(inner));
};

describe('the copy control on a re-read row', () => {
  it('copies from an icon button named Copy these requests as Markdown', async () => {
    const seen = await onSessionPage(copyFixture, (page) =>
      controlsNamed(page.root, COPY).map((control) => ({
        tag: control.nodeName,
        named: namesOf(control, elementsIn(page.root)).includes('copy these requests as markdown'),
        icon: elementsIn(control).some(drawsIcon),
        words: readAt(control, WIDE),
      })),
    );

    expect(seen).toEqual([{ tag: 'BUTTON', named: true, icon: true, words: '' }]);
  });

  it('heads the cause column of the copied table why re-read', async () => {
    const written = clipboardTakes();

    await onSessionPage(copyFixture, (page) => pressNamed(page.root, COPY));

    expect(written.map((text) => ({ column: tableOf(text).header[COL.cause], old: text.toLowerCase().includes('rewrite cause') }))).toEqual([{ column: 'why re-read', old: false }]);
  });
});
