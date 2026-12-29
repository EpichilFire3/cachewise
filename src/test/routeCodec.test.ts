import { describe, expect, it } from 'vitest';
import { parseRoute, routeFragment, routeTitle, type Page, type Route } from '../ui/lib/route';

// Spec Behaviour 17 (the screen is a function of the URL fragment), 18 (choosing a session writes
// "#/sessions/<id>" with the id percent-encoded; "Back to Sessions" writes "#/sessions"), 19 (the
// document title is "<Screen> - cachewise"), Failure 29 (a fragment matching no route is not found),
// 30 ("#/sessions/" with an empty id is item 29) and 31 (an id outside the URL-safe set survives the
// round trip; malformed percent-encoding is item 29). The codec is a pure pair with a title function.

describe('parseRoute', () => {
  const rows: { fragment: string; route: Route }[] = [
    { fragment: '#/live', route: { name: 'live' } },
    { fragment: '#/sessions', route: { name: 'sessions' } },
    { fragment: '#/sessions/abc-123', route: { name: 'session', id: 'abc-123' } },
    { fragment: '#/sessions/a%20b', route: { name: 'session', id: 'a b' } },
    { fragment: '#/replay', route: { name: 'replay' } },
    { fragment: '#/settings', route: { name: 'settings' } },
    // LPS-01 spec item 1: the empty fragment and "#/" open Home; Live stays at "#/live".
    { fragment: '', route: { name: 'home' } },
    { fragment: '#', route: { name: 'home' } },
    { fragment: '#/', route: { name: 'home' } },
  ];

  it.each(rows)('reads "$fragment" as the $route.name route', ({ fragment, route }) => {
    expect(parseRoute(fragment)).toEqual(route);
  });

  // Failure 29, 30 and 31: no route, an empty session id, and percent-encoding that does not decode.
  const notFoundRows: { what: string; fragment: string }[] = [
    { what: 'an unknown screen', fragment: '#/nope' },
    { what: 'a known screen with a trailing segment', fragment: '#/live/extra' },
    { what: 'a screen name in the wrong case', fragment: '#/LIVE' },
    { what: 'a session fragment with an empty id', fragment: '#/sessions/' },
    { what: 'a lone percent sign', fragment: '#/sessions/%' },
    { what: 'a percent sign before non-hex characters', fragment: '#/sessions/%zz' },
    { what: 'an escape that is not valid UTF-8', fragment: '#/sessions/%E9' },
  ];

  it.each(notFoundRows)('reads $what ("$fragment") as not found', ({ fragment }) => {
    expect(parseRoute(fragment)).toEqual({ name: 'notFound' });
  });
});

describe('routeFragment', () => {
  // Behaviour 17 and 20 address each screen to its fragment; Behaviour 18 percent-encodes the id.
  const rows: { what: string; page: Page; fragment: string }[] = [
    { what: 'Live', page: { name: 'live' }, fragment: '#/live' },
    { what: 'Sessions', page: { name: 'sessions' }, fragment: '#/sessions' },
    { what: 'Replay', page: { name: 'replay' }, fragment: '#/replay' },
    { what: 'Settings', page: { name: 'settings' }, fragment: '#/settings' },
    { what: 'a session with a URL-safe id', page: { name: 'session', id: 'abc-123' }, fragment: '#/sessions/abc-123' },
    { what: 'a session whose id holds a space', page: { name: 'session', id: 'a b' }, fragment: '#/sessions/a%20b' },
  ];

  it.each(rows)('writes $what as "$fragment"', ({ page, fragment }) => {
    expect(routeFragment(page)).toBe(fragment);
  });
});

describe('session id round trip', () => {
  // Failure 31: one partition per character class the criterion names, then all of them in one id.
  const rows: { what: string; id: string }[] = [
    { what: 'a space', id: 'a b' },
    { what: 'a slash', id: 'a/b' },
    { what: 'a percent sign', id: '100%' },
    { what: 'an encoded-looking percent sequence', id: 'a%20b' },
    { what: 'a non-ASCII character', id: 'café' },
    { what: 'a CJK character', id: '会话' },
    { what: 'a hash and a question mark', id: 'a#b?c' },
    { what: 'a space, a slash, a percent sign and a non-ASCII character', id: 'a b/c%d é' },
  ];

  it.each(rows)('reads back the same id when it holds $what', ({ id }) => {
    expect(parseRoute(routeFragment({ name: 'session', id }))).toEqual({ name: 'session', id });
  });
});

describe('routeTitle', () => {
  // Behaviour 19 quotes "<Screen> - cachewise" and the screen names; ticket #75, Behaviour 2 titles the
  // sessions table's screen "All sessions"; ticket #94, spec L1 Behaviour 24, titles the replay screen "What-if".
  const rows: { route: Route; title: string }[] = [
    { route: { name: 'live' }, title: 'Live - cachewise' },
    { route: { name: 'sessions' }, title: 'All sessions - cachewise' },
    { route: { name: 'session', id: 'abc-123' }, title: 'Session detail - cachewise' },
    { route: { name: 'replay' }, title: 'What-if - cachewise' },
    { route: { name: 'settings' }, title: 'Settings - cachewise' },
    { route: { name: 'notFound' }, title: 'Not found - cachewise' },
  ];

  it.each(rows)('titles the $route.name route "$title"', ({ route, title }) => {
    expect(routeTitle(route)).toBe(title);
  });
});
