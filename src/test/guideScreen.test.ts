import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory } from '../core/replay';
import type { SessionView } from '../core/sessions';
import type { ReplayResponse } from '../server/app';
import { Guide } from '../ui/screens/Guide';
import { HowItWorks } from '../ui/screens/HowItWorks';
import { T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { PREFIX, PRICES, req, session } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { attrOf } from './theme';

// Spec ui-revision Behaviour 21: the Guide's jump links to its sections in the order Using cachewise, A first
// visit, Reading a Live card, Why some costs are ranges, Hooks and the status line, Glossary, How it works; the
// drafted text, which the build may tighten but keeps every fact of; and How it works, the existing theory
// material unchanged in substance. Facts are read through the markers the spec names, in lower case (ledger
// Ruling 10); a section is the markup from its title to the next section's title (Ruling 5). The Guide is
// rendered over a seeded replay response, as howItWorksScreen.test.ts renders How it works.

afterEach(() => {
  vi.useRealTimers();
});

function replayOf(sessions: SessionView[], found = true): ReplayResponse {
  return { logDir: '/logs/checked-here', found, replay: replayHistory(sessions, PRICES), hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } } };
}

/** One priced request that wrote a 100,000-token prefix to the 1-hour cache. */
const PRICED = replayOf([session([req('msg_1', T0, { write1h: PREFIX })])]);

/** No log folder found. */
const NO_LOGS = replayOf([], false);

function rendered(response: ReplayResponse, screen: ReactElement): string {
  return renderSeeded([[['replay'], response]], screen, NOW);
}

function guide(response: ReplayResponse = PRICED): string {
  return rendered(response, createElement(Guide, {}));
}

const LABELS = ['using cachewise', 'a first visit', 'reading a live card', 'why some costs are ranges', 'hooks and the status line', 'glossary', 'how it works'];

/** The text of each section, in the order of LABELS; a section whose title is not found is empty. */
function sectionTexts(markup: string): string[] {
  const headings = [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ at: m.index ?? 0, text: textOf(m[2] ?? '') }));
  const starts: number[] = [];
  let from = 0;
  for (const label of LABELS) {
    const at = headings.find((h) => h.at >= from && h.text.includes(label))?.at ?? markup.length;
    starts.push(at);
    from = at + 1;
  }
  return starts.map((at, k) => textOf(markup.slice(at, starts[k + 1] ?? markup.length)));
}

describe('Guide jump links', () => {
  it('links the seven sections in order with their names', () => {
    const links = [...guide().matchAll(/<a\b[^>]*href="#\/guide\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g)]
      .slice(0, 7)
      .map((m) => ({ href: attrOf(m[0], 'href'), text: textOf(m[1] ?? '') }));

    expect(links).toEqual([
      { href: '#/guide/using', text: expect.stringContaining('using cachewise') },
      { href: '#/guide/first-visit', text: expect.stringContaining('a first visit') },
      { href: '#/guide/live-card', text: expect.stringContaining('reading a live card') },
      { href: '#/guide/ranges', text: expect.stringContaining('why some costs are ranges') },
      { href: '#/guide/hooks', text: expect.stringContaining('hooks and the status line') },
      { href: '#/guide/glossary', text: expect.stringContaining('glossary') },
      { href: '#/guide/how', text: expect.stringContaining('how it works') },
    ]);
  });
});

describe('Guide sections', () => {
  // Behaviour 21's drafted text, one row per section, each marker a name or term the spec uses.
  const facts: { what: string; index: number; markers: (string | RegExp)[] }[] = [
    { what: 'Using cachewise', index: 0, markers: ['claude code', 'log', 'home folder', 'settings', 'parse cache'] },
    { what: 'A first visit', index: 1, markers: ['1-hour', 'ping'] },
    // Spec L1 Behaviour 31 (ticket #81): the sentence and its source, the meter and countdown, the details. The fuse and
    // Just went cold parts are LC-02's (ticket Out of scope), so they are not asked of this ticket's Guide.
    {
      what: 'Reading a Live card',
      index: 2,
      markers: [
        'sentence',
        'meter',
        'countdown',
        'details',
        'warmth',
        // Ticket #94, spec L1 Behaviour 1: the three words for a session's cache state.
        /\bworking\b/,
        /\bwarm\b/,
        /\bcold\b/,
        'wake cost',
        'penalty',
        'exposure',
      ],
    },
    { what: 'Why some costs are ranges', index: 3, markers: ['price file', 'verified', '0.8', '1.25'] },
    { what: 'Hooks and the status line', index: 4, markers: ['notify hook', 'status line', 'snippet', 'settings'] },
    {
      what: 'Glossary',
      index: 5,
      markers: [
        'cache window',
        'warmth',
        'request gap',
        'away gap',
        'wakeup',
        'rewrite',
        'rewrite cause',
        'policy',
        'replay',
        'break-even',
        'ping',
        'exposure',
        'keep-warm',
      ],
    },
  ];

  it.each(facts)('names $markers in the $what section', ({ index, markers }) => {
    const text = sectionTexts(guide())[index] ?? '';

    expect(markers.filter((marker) => !(typeof marker === 'string' ? text.includes(marker) : marker.test(text)))).toEqual([]);
  });

  // "The screens in order for a first visit: Live, then Sessions, then one session, then Replay." Ticket #94, spec L1
  // Behaviour 24, labels the Replay screen "What-if".
  it('puts Live, Sessions and What-if in that order in the first-visit section', () => {
    const text = sectionTexts(guide())[1] ?? '';
    const at = (word: RegExp): number => word.exec(text)?.index ?? -1;

    const positions = [at(/\blive\b/), at(/\bsessions\b/), at(/\bwhat-if\b/)];

    expect({ found: positions.every((p) => p >= 0), ordered: [...positions].sort((a, b) => a - b) }).toEqual({ found: true, ordered: positions });
  });
});

describe('Guide Glossary', () => {
  // Behaviour 21: "Glossary: ... the glossary's definitions where it has one", with every fact (AC2). The
  // facts are hand-written from docs/CONTEXT.md's definitions as quoted in the ledger (Bundle, round 1, ship
  // wave 1), in lower case; each is a fact of its term's definition, read within the Glossary section.
  // A fact is a literal phrase, or a pattern where the spec allows the build to tighten the wording (Behaviour 21).
  const definitions: { term: string; facts: (string | RegExp)[] }[] = [
    { term: 'cache window', facts: ['5 minutes', '1 hour', 'per request', 'context window'] },
    { term: 'warmth', facts: ['share', 'last request', 'expiry'] },
    { term: 'request gap', facts: ['consecutive requests', 'from one reply to the next', 'start of one request to the start of the next'] },
    {
      term: 'away gap',
      facts: [
        /\bturn\b/,
        /\bwaiting\b/,
        /next\s+(?:human\s+|user\s+)?prompt/,
        /\bthe\s+session\b/,
        /not\s+ended\s+by\s+(?:a\s+)?wakeups?|wakeups?\s+(?:do(?:es)?\s+not|don't|never)\s+end/,
      ],
    },
    {
      term: 'wakeup',
      // The fact: no prompt of the person caused it ("no human prompt caused", "none of your prompts caused").
      facts: ['away gap', /\b(?:no|none|not|never|without)\b[^.]{0,60}\bprompt/, 'task notification', 'subagent hand-back', 'scheduled wakeup'] },
    { term: 'rewrite', facts: ['already cached', 'did not read', 'compaction', '5%', '2,000 tokens'] },
    { term: 'rewrite cause', facts: ['compaction', 'expiry', 'model switch', 'early prefix change', 'unknown', 'not the cause of a wakeup'] },
    { term: 'exposure', facts: ['model switch', 'plugin change', 'every warm session', 'upper bound', 'deferred mcp tools'] },
    { term: 'policy', facts: ['across gaps', '5-minute window', '1-hour window', 'keep-warm pings', 'compare policies'] },
    { term: 'replay', facts: [/re-?pric\w*|pric\w*\b[^.]{0,60}\bagain/, 'past cache timelines', 'policy'] },
  ];

  it.each(definitions)('carries the facts of the $term definition', ({ facts }) => {
    const text = sectionTexts(guide())[5] ?? '';

    expect(facts.filter((fact) => !(typeof fact === 'string' ? text.includes(fact) : fact.test(text)))).toEqual([]);
  });
});

// Spec e2-tokens-first Behaviour 7, 9, 22 and 23 and Failure 30. Facts are read through the words the spec and
// ticket #67 use, in lower case; the build may word the sentences around them.
describe('Guide on API prices', () => {
  // Spec ui-declutter-and-cache-actions Behaviour 8: the words stand in the costs line and "nowhere else on that screen".
  it('says at API prices once, in the line about its costs', () => {
    const text = textOf(guide());

    expect({ times: text.split('at api prices').length - 1, line: text.includes('costs are estimates at api prices.'), link: text.includes('how costs are estimated') }).toEqual({
      times: 1,
      line: true,
      link: true,
    });
  });

  // Behaviour 22: "says, in this order". Each marker is looked for after the one before it. The step "at API
  // prices" is gone with Behaviour 8 above, and Failure 4 words the last one: a confirmed price "has no range", "one dollar figure".
  // The spec quotes no Guide sentence, so the last step also takes "a range whose two ends read the same is not shown".
  it('says in order why tokens lead, that dollars are a yardstick, the range and when a cost has none', () => {
    const steps: { what: string; marker: RegExp }[] = [
      { what: 'tokens are what a subscription spends', marker: /\btokens?\b[^.]*\bsubscription|\bsubscription[^.]*\btokens?\b/ },
      { what: 'a yardstick', marker: /\byardstick\b/ },
      { what: '0.8x to 1.25x', marker: /0\.8\D{1,8}1\.25/ },
      {
        what: 'one figure',
        marker:
          /\bonce\b|\bno range\b|\bone (?:dollar )?figure\b|\b(?:range|ends)\b[^.]{0,80}\b(?:same|equal)\b[^.]{0,80}\b(?:(?:not|never|isn't) (?:shown|printed)|left out)\b|\b(?:(?:not|never|isn't) (?:shown|printed)|left out)\b[^.]{0,80}\b(?:same|equal)\b/,
      },
    ];
    let rest = sectionTexts(guide())[3] ?? '';

    const missing = steps.filter(({ marker }) => {
      const match = marker.exec(rest);
      if (match !== null) rest = rest.slice(match.index + match[0].length);
      return match === null;
    });

    expect(missing.map((step) => step.what)).toEqual([]);
  });

  const rangeFacts: { fact: string; marker: RegExp }[] = [
    { fact: "Anthropic's pay-per-token API", marker: /\banthropic[^.]*pay-per-token/ },
    { fact: 'a Pro or Max plan', marker: /\bpro\b[^.]{0,12}\bmax\b/ },
    { fact: 'that it is not a bill', marker: /\b(?:not|never|isn't)\b[^.]{0,20}\bbill\b/ },
    { fact: 'a price that is not verified', marker: /\b(?:not|isn't)\b[^.]{0,20}\bverified\b|\bunverified\b/ },
  ];

  it.each(rangeFacts)('names $fact in Why some costs are ranges', ({ marker }) => {
    expect(sectionTexts(guide())[3] ?? '').toMatch(marker);
  });

  // The spec gives the term and, in Behaviour 22, what it means.
  const terms: { term: string; definition: RegExp }[] = [
    { term: 'Price range', definition: /\bprice range\b.{0,300}(?:0\.8\D{1,8}1\.25|verified)/ },
  ];

  it.each(terms)('defines $term in the Glossary', ({ definition }) => {
    expect(sectionTexts(guide())[5] ?? '').toMatch(definition);
  });

  // Behaviour 9's cost line, without "at API prices", which the test above keeps to the costs line.
  it('uses the words of the cost line in Reading a Live card', () => {
    const text = sectionTexts(guide())[2] ?? '';
    const words = ['wake cost now', 're-reads', 'after expiry', 'rewrites', 'penalty', 'last request', 'with its reply'];

    expect(words.filter((word) => !text.includes(word))).toEqual([]);
  });

  const sentences = (): string[] => textOf(guide()).split(/(?<=[.!?])\s+/);

  it('states no waiting time in seconds', () => {
    expect(sentences().filter((sentence) => /\bwait/.test(sentence) && /\d\s?(?:s|secs?|seconds?)\b/.test(sentence))).toEqual([]);
  });

  it('states no share of a plan limit', () => {
    expect(sentences().filter((sentence) => /\d\s?(?:%|percent)/.test(sentence) && /\b(?:plan|quota|allowance)\b/.test(sentence))).toEqual([]);
  });
});

/** The opening tags of the sliders. */
function sliders(markup: string): string[] {
  return [...markup.matchAll(/<input\b[^>]*>/g)].map((m) => m[0]).filter((tag) => attrOf(tag, 'type') === 'range');
}

describe('Guide How it works', () => {
  // Behaviour 21: "How it works: the existing theory material, unchanged in substance."
  it('carries the How it works text whole on a priced history', () => {
    const own = textOf(rendered(PRICED, createElement(HowItWorks))).trim();

    const text = textOf(guide(PRICED));

    expect({ drawn: own.length > 0, carried: text.includes(own) }).toEqual({ drawn: true, carried: true });
  });

  // The base spec's slider runs from 0 to twice the window, starting at 0 (howItWorksScreen.test.ts).
  it('draws the time-away slider from 0 to 120 minutes on a 1-hour history', () => {
    expect(sliders(guide(PRICED)).map((tag) => ({ min: attrOf(tag, 'min') ?? '0', max: attrOf(tag, 'max'), value: attrOf(tag, 'value') }))).toEqual([
      { min: '0', max: '120', value: '0' },
    ]);
  });

  // The base spec's Failure 40: with no logs the theory shows its example numbers.
  it('shows the example numbers given no logs', () => {
    const text = textOf(guide(NO_LOGS));

    expect(['100,000', '$0.05', '$1.00'].filter((shown) => !text.includes(shown))).toEqual([]);
  });
});
