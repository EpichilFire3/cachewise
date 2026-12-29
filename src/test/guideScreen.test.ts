import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory } from '../core/replay';
import type { ReplayResponse } from '../server/app';
import { guideHeadingId, type GuideSection, parseRoute } from '../ui/lib/route';
import { Guide } from '../ui/screens/Guide';
import { Shell } from '../ui/Shell';
import { elementsNamed, shapeIn, shapeOf } from './controlRig';
import { T0 } from './jsonl';
import { PREFIX, PRICES, req, session } from './replayFixtures';
import { renderSeeded } from './screens';
import { served } from './servedReplay';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { attrOf, elementOf, openAncestors } from './theme';

// Spec ui-declutter-and-cache-actions Behaviour 69: the Guide's five sections, each listed in its contents, and what
// each holds; and Behaviour 25: no slider, and one link to Home in place of the cache explainer. Text is lower case
// (statementText.ts). A section is the markup from its title, found by the id its jump link moves focus to, to the next
// section's title. The Guide is rendered over a seeded replay response.

afterEach(() => {
  vi.useRealTimers();
});

/** One priced request that wrote a 100,000-token prefix to the 1-hour cache. */
const PRICED: ReplayResponse = { logDir: '/logs/checked-here', found: true, replay: served(replayHistory([session([req('msg_1', T0, { write1h: PREFIX })])], PRICES)) };

const guide = (): string => renderSeeded([[['replay'], PRICED]], createElement(Guide, {}), NOW);

const SECTIONS: { id: GuideSection; label: string }[] = [
  { id: 'states', label: 'the three states' },
  { id: 'actions', label: 'what you can do' },
  { id: 'screens', label: 'screens' },
  { id: 'glossary', label: 'glossary' },
  { id: 'advanced', label: 'advanced' },
];

/** Where the id of a section's title stands in the markup. */
function titleAt(markup: string, section: GuideSection): number {
  const at = markup.indexOf(` id="${guideHeadingId(section)}"`);
  if (at < 0) throw new Error(`the Guide has no title for its section ${section}`);
  return at;
}

/** The markup of a section, its title's text included. */
function sectionOf(markup: string, section: GuideSection): string {
  const from = markup.indexOf('>', titleAt(markup, section)) + 1;
  const next = SECTIONS[SECTIONS.findIndex(({ id }) => id === section) + 1];
  return markup.slice(from, next === undefined ? markup.length : markup.lastIndexOf('<', titleAt(markup, next.id)));
}

const linksIn = (markup: string): string[] => elementsNamed(markup, ['a']).map(({ open }) => attrOf(open, 'href') ?? '');

const iconsIn = (markup: string): string[] => elementsNamed(markup, ['svg']).map(({ whole }) => shapeIn(whole));

describe('Guide contents', () => {
  it('link the five sections in order with their names', () => {
    const links = [...guide().matchAll(/<a\b[^>]*href="#\/guide\/[^"]*"[^>]*>([\s\S]*?)<\/a>/g)].slice(0, 5).map((m) => ({ href: attrOf(m[0], 'href'), text: said(m[1] ?? '') }));

    expect(links).toEqual(SECTIONS.map(({ id, label }) => ({ href: `#/guide/${id}`, text: label })));
  });
});

describe('Guide sections', () => {
  it.each(SECTIONS)('titles its section $id "$label"', ({ id, label }) => {
    expect(said(sectionOf(guide(), id)).startsWith(label)).toBe(true);
  });

  // "Working, Warm, Cold, one line each with its icon". The icons are those of the bundle's three states.
  it('gives the three states, each with its icon', () => {
    const states = sectionOf(guide(), 'states');
    const text = said(states);
    const icons = [shapeOf('activity'), shapeOf('flame'), shapeOf('snowflake')];

    expect({
      missing: [/\bworking\b/, /\bwarm\b/, /\bcold\b/].filter((word) => !word.test(text)),
      icons: [...new Set(iconsIn(states).filter((shape) => icons.includes(shape)))],
    }).toEqual({ missing: [], icons });
  });

  // "reply in time, get a warning, reopen, archive, change the cache setting, one line each with a link to its screen"
  it('gives the five things to do, each with a link to a screen', () => {
    const actions = sectionOf(guide(), 'actions');
    const text = said(actions);
    const links = linksIn(actions);

    expect({
      missing: [/\brepl(?:y|ies)\b/, /\bwarn/, /\breopen/, /\barchiv/, /\bsettings?\b/].filter((word) => !word.test(text)),
      links: links.length,
      dead: links.filter((href) => parseRoute(href).name === 'notFound'),
    }).toEqual({ missing: [], links: 5, dead: [] });
  });

  // "a five-row list with the rail's icons"
  it("lists five screens with the rail's icons", () => {
    const rail = elementsNamed(renderSeeded([], createElement(Shell, { route: { name: 'notFound' } }), NOW), ['a']).map(({ whole }) => shapeIn(whole)).filter((shape) => shape !== '');

    const icons = iconsIn(sectionOf(guide(), 'screens')).filter((shape) => rail.includes(shape));

    expect(new Set(icons).size).toBe(5);
  });

  // The disclosure may stand around the section's title or after it.
  it('keeps Advanced in a closed disclosure', () => {
    const markup = guide();
    const around = openAncestors(markup, titleAt(markup, 'advanced')).filter(({ tag }) => tag === 'details');
    const after = elementsNamed(sectionOf(markup, 'advanced'), ['details']).map(({ open }) => elementOf(open));

    expect([...around, ...after].map(({ attrs }) => attrs.includes('open'))).toEqual([false]);
  });
});

describe('Guide Glossary', () => {
  const TERMS = ['cache', 'warm', 'cold', 'token', 're-read', 'cache window', 'estimate', 'break', 'archive', 'option'];

  const entries = (): { term: string; definition: string }[] =>
    [...sectionOf(guide(), 'glossary').matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => ({ term: said(m[1] ?? ''), definition: said(m[2] ?? '') }));

  it('defines the ten terms of the spec and no other', () => {
    expect(entries().map(({ term }) => term).sort()).toEqual([...TERMS].sort());
  });

  it('defines each term in 15 words or fewer', () => {
    const lengths = entries().map(({ term, definition }) => ({ term, words: definition.split(/\s+/).filter((word) => word !== '').length }));

    expect({ defined: lengths.filter(({ words }) => words > 0).length, long: lengths.filter(({ words }) => words > 15) }).toEqual({ defined: 10, long: [] });
  });
});

describe('what the Guide leaves to another screen', () => {
  // Behaviour 25: "it has no slider, no warm-against-cold panel and no setup snippet, and it links to Home once."
  it('has no slider and no warm-against-cold panel, and links to Home once', () => {
    const markup = guide();

    expect({
      sliders: elementsNamed(markup, ['input']).filter(({ open }) => attrOf(open, 'type') === 'range').length,
      panel: ['back in time', 'back late'].filter((title) => said(markup).includes(title)),
      home: linksIn(markup).filter((href) => parseRoute(href).name === 'home').length,
    }).toEqual({ sliders: 0, panel: [], home: 1 });
  });
});

// Spec e2-tokens-first Failure 30.
describe('Guide on what it cannot know', () => {
  const sentences = (): string[] => said(guide()).split(/(?<=[.!?])\s+/);

  it('states no waiting time in seconds', () => {
    expect(sentences().filter((sentence) => /\bwait/.test(sentence) && /\d\s?(?:s|secs?|seconds?)\b/.test(sentence))).toEqual([]);
  });

  it('states no share of a plan limit', () => {
    expect(sentences().filter((sentence) => /\d\s?(?:%|percent)/.test(sentence) && /\b(?:plan|quota|allowance)\b/.test(sentence))).toEqual([]);
  });
});
