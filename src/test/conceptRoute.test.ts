import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCENES } from '../core/concept';
import { parseRoute, routeFragment, routeTitle, type Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { captionsIn, firstStepOf, stepOf, TITLE } from './conceptRig';
import { renderSeeded, textIn } from './screens';
import { NOW } from './shellFixtures';
import { attrOf } from './theme';

// Spec e7-concept-walkthrough Behaviour 1 (#/concept opens the screen, its title and the browser's title),
// 4 (the Guide's sentence), ticket #94's Behaviour 21 and 24 (its place in the rail and its title) and Failure 28
// (any other address is "No such page"). Ticket #102's Behaviour 73 (an address names a scene, else the first) and
// Failure 13: "Every address of the former concept story lands on the save scene." The Shell renders from a route
// value alone, so the screen is read as it first stands.

afterEach(() => {
  vi.useRealTimers();
});

function shell(route: Route): string {
  return renderSeeded([], createElement(Shell, { route }), NOW);
}

const at = (fragment: string): string => shell(parseRoute(fragment));

/** Text with no space before a full stop, which textIn leaves where a link ends. */
const tidy = (text: string): string => text.replace(/\s+\./g, '.');

function heading(markup: string): string {
  return textIn(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(markup)?.[1] ?? '');
}

const SCENE_LIST = SCENES.map(({ id }) => ({ id }));

/** The last part of each address the former story had, one for each of its eight beats. */
const FORMER = ['working', 'walk-away', 'quicksave', 'hibernate', 'hours-pass', 'continue', 'restore', 'fork'].map((beat) => ({ beat }));

const links = (markup: string): string[] => [...markup.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);

describe('the walkthrough address', () => {
  it('reads #/concept as the concept route', () => {
    expect(parseRoute('#/concept')).toEqual({ name: 'concept' });
  });

  it('writes the concept page as #/concept', () => {
    expect(routeFragment({ name: 'concept' })).toBe('#/concept');
  });

  it.each(SCENE_LIST)('reads the address it writes for the scene $id as that scene', ({ id }) => {
    expect(parseRoute(routeFragment({ name: 'concept', scene: id }))).toEqual({ name: 'concept', scene: id });
  });

  const titled: { what: string; route: Route }[] = [
    { what: 'the walkthrough', route: { name: 'concept' } },
    { what: 'a scene of it', route: { name: 'concept', scene: 'flush' } },
  ];

  it.each(titled)('titles the browser page of $what', ({ route }) => {
    expect(routeTitle(route)).toBe('If your agent managed its cache - cachewise');
  });

  const wrong: { what: string; fragment: string }[] = [
    { what: 'an unknown scene', fragment: '#/concept/nope' },
    { what: 'an empty scene', fragment: '#/concept/' },
    { what: 'a further segment', fragment: '#/concept/quicksave/extra' },
    { what: 'an empty further segment', fragment: '#/concept/quicksave/' },
    { what: 'a beat in the wrong case', fragment: '#/concept/Quicksave' },
    { what: "a beat's name in place of its id", fragment: '#/concept/walk%20away' },
    { what: 'a word every object knows', fragment: '#/concept/constructor' },
    { what: 'the screen in the wrong case', fragment: '#/CONCEPT' },
  ];

  it.each(wrong)('shows No such page for $what ("$fragment")', ({ fragment }) => {
    const text = textIn(at(fragment));

    expect({ noSuchPage: text.includes('No such page'), walkthrough: text.includes(TITLE) }).toEqual({ noSuchPage: true, walkthrough: false });
  });
});

describe('the walkthrough as it opens', () => {
  it('has the title as its level-1 heading', () => {
    expect(heading(at('#/concept'))).toBe('If your agent managed its cache');
  });

  it('stands on the first scene from #/concept', () => {
    expect(captionsIn(textIn(at('#/concept')))).toEqual([stepOf(0).caption]);
  });

  it.each(SCENE_LIST)('stands on the first step of $id from its address', ({ id }) => {
    expect(captionsIn(textIn(at(routeFragment({ name: 'concept', scene: id }))))).toEqual([stepOf(firstStepOf(id)).caption]);
  });

  it.each(FORMER)('stands on the save scene from the former address #/concept/$beat', ({ beat }) => {
    expect(captionsIn(textIn(at(`#/concept/${beat}`)))).toEqual([stepOf(firstStepOf('save')).caption]);
  });
});

describe('the rail on the walkthrough', () => {
  const screenLinks = (markup: string): string[] =>
    links(markup)
      .map((tag) => attrOf(tag, 'href') ?? '')
      .filter((href) => ['#/', '#/live', '#/continue', '#/sessions', '#/replay', '#/settings', '#/guide', '#/concept'].includes(href));

  // Ticket #94, spec L1 Behaviour 21: "The rail holds seven items in this order ...: Home, Guide, Live, Continue,
  // What-if, Concept, Settings." Behaviour 24: "No address changes", so What-if stays at #/replay.
  it('keeps its seven links in order', () => {
    expect(screenLinks(at('#/concept')).slice(0, 7)).toEqual(['#/', '#/guide', '#/live', '#/continue', '#/replay', '#/concept', '#/settings']);
  });

  // Behaviour 24: "the concept's rail label is "Concept"".
  it('links to the walkthrough as Concept on another screen', () => {
    const found = [...shell({ name: 'replay' }).matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].filter((m) => attrOf(m[0], 'href') === '#/concept').map((m) => textIn(m[1] ?? ''));

    expect(found).toEqual(['Concept']);
  });

  const addresses: { fragment: string }[] = [{ fragment: '#/concept' }, { fragment: '#/concept/hibernate' }];

  it.each(addresses)('marks only Concept as current from $fragment', ({ fragment }) => {
    const current = links(at(fragment)).filter((tag) => attrOf(tag, 'aria-current') !== undefined);

    expect(current.map((tag) => attrOf(tag, 'href'))).toEqual(['#/concept']);
  });
});

describe('the Guide and the walkthrough', () => {
  /** The markup from the title of Using cachewise to the next section's title. */
  function usingSection(markup: string): string {
    const headings = [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ at: m.index ?? 0, text: textIn(m[2] ?? '') }));
    const from = headings.findIndex((h) => h.text.includes('Using cachewise'));
    return from < 0 ? '' : markup.slice(headings[from]?.at, headings[from + 1]?.at);
  }

  it('ends Using cachewise with the sentence about where this is going', () => {
    const text = tidy(textIn(usingSection(at('#/guide'))));

    expect(text.slice(-'Where this is going: a simulation of saves for local models.'.length)).toBe('Where this is going: a simulation of saves for local models.');
  });

  it('links the words "a simulation of saves for local models" to #/concept', () => {
    const found = [...usingSection(at('#/guide')).matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)]
      .filter((m) => attrOf(m[0], 'href') === '#/concept')
      .map((m) => textIn(m[1] ?? ''));

    expect(found).toEqual(['a simulation of saves for local models']);
  });

  it('keeps seven jump links and no eighth', () => {
    const sections = links(at('#/guide'))
      .map((tag) => attrOf(tag, 'href') ?? '')
      .filter((href) => href.startsWith('#/guide/'));

    expect([...new Set(sections)].sort()).toEqual([
      '#/guide/first-visit',
      '#/guide/glossary',
      '#/guide/hooks',
      '#/guide/how',
      '#/guide/live-card',
      '#/guide/ranges',
      '#/guide/using',
    ]);
  });
});
