import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ForkSource } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { T0 } from './jsonl';
import { SESSION_ID } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { sessionsResponse, view } from './themeScreens';

// The owner's ruling of 2026-12-29 (spec ui-declutter Addendum 3): a session's page is headed by the person's own name
// for the session and prints the title the log gives it as the labelled value "Original title"; a fork's page prints
// its source as "Forked from". Neither value is printed when it does not apply.

afterEach(() => {
  vi.useRealTimers();
});

const TITLE = 'Compaction study';
const KNOWN: ForkSource = { id: 'source-1', session: { title: 'Earlier study', project: 'proj-a', startTs: T0 } };
const GONE: ForkSource = { id: 'source-1', session: null };

/** The session's page, its session named `ownName` by the person (undefined: not renamed) and forked from `fork`. */
function page(ownName: string | undefined, fork: ForkSource | null): string {
  const detail: SessionDetailResponse = { ...view, title: TITLE, forkedFrom: fork, notifies: [] };
  const listed = sessionsResponse();
  const sessions: SessionsResponse = {
    ...listed,
    sessions: listed.sessions.map((s) => (s.id === SESSION_ID && ownName !== undefined ? { ...s, title: TITLE, marks: { name: ownName } } : s)),
  };
  return renderSeeded(
    [
      [['sessions'], sessions],
      [['sessions', SESSION_ID], detail],
    ],
    createElement(SessionDetail, { id: SESSION_ID }),
    NOW,
  );
}

/** The labelled values of the page, label to the markup of its value. */
const valuesOf = (markup: string): Record<string, string> =>
  Object.fromEntries([...markup.matchAll(/<dt>([^<]*)<\/dt><dd>([\s\S]*?)<\/dd>/g)].map((m) => [m[1], m[2]]));

const headingOf = (markup: string): string | undefined => /<h1[^>]*>([^<]*)<\/h1>/.exec(markup)?.[1];

describe("a session's origin on its page", () => {
  it('heads a renamed session with the name the person gave it', () => {
    expect(headingOf(page('My name for it', null))).toBe('My name for it');
  });

  it('prints the title of a renamed session as Original title', () => {
    expect(valuesOf(page('My name for it', null))['Original title']).toBe(TITLE);
  });

  it('prints no Original title on a session that was not renamed', () => {
    const markup = page(undefined, null);

    expect({ heading: headingOf(markup), labels: Object.keys(valuesOf(markup)) }).toEqual({ heading: TITLE, labels: expect.not.arrayContaining(['Original title']) });
  });

  it('prints no Original title when the name is the title', () => {
    expect(Object.keys(valuesOf(page(TITLE, null)))).not.toContain('Original title');
  });

  it("links a fork's source by its name under Forked from", () => {
    expect(valuesOf(page(undefined, KNOWN))['Forked from']).toMatch(/^<a href="#\/sessions\/source-1"[^>]*>Earlier study<\/a>$/);
  });

  it('says that the source of a fork is no longer in the log folder', () => {
    expect(valuesOf(page(undefined, GONE))['Forked from']).toBe('a session no longer in the log folder');
  });

  it('prints no Forked from on a session that is no fork', () => {
    expect(Object.keys(valuesOf(page(undefined, null)))).not.toContain('Forked from');
  });
});
