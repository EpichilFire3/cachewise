import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window } from '../core/pricing';
import { differs, missesLine, receiptLine, saysLine, type Receipt, type StatusLineReport } from '../core/statusLine';

// Spec cachewise-others Addendum 1: Behaviour 33 and 39 (the Settings receipt lines), Behaviour 38 (the
// card's "Claude Code says" line, its miss line and the "differs" mark), Failure 43 (misses with no cause
// or time) and Failure 44 (absent fields: "window not named", "expiry not named", "warmth not named"; the
// mark compares only what both sides name). Every quoted text is the spec's. The local time zone is UTC
// (pinned with vi.stubEnv, ledger Ruling S1), so each HH:MM and HH:MM:SS below is read off the ISO instant.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const MIN = 60_000;

/** When the report reached the server: HH:MM:SS 12:00:05, HH:MM 12:00. */
const AT = Date.parse('2026-12-08T12:00:05.000Z');
/** A minute after the report arrived. */
const NOW = Date.parse('2026-12-08T12:01:05.000Z');
/** The report's 1-hour expiry: HH:MM 13:00. */
const EXPIRES_1H = Date.parse('2026-12-08T13:00:00.000Z');
/** When the last miss happened: HH:MM 12:00. */
const LAST_MISS = Date.parse('2026-12-08T12:00:30.000Z');
/** When the server started: HH:MM 11:58. */
const STARTED = Date.parse('2026-12-08T11:58:20.000Z');

const FULL_ID = '3f2b1c9e-8d4a-4e6f-9b1a-2c3d4e5f6a7b';

/** A warm 1-hour report expiring at 13:00 with no misses, with the patch applied. */
function report(patch: Partial<StatusLineReport> = {}): StatusLineReport {
  return {
    ttl: '1h',
    warm: true,
    expiresAt: EXPIRES_1H,
    requests: 12,
    misses: 0,
    lastMissAt: null,
    lastMissCause: null,
    missCauses: [],
    at: AT,
    ...patch,
  };
}

/** The name of a session the log folder holds. */
const SESSION_NAME = 'Compaction study';

/**
 * What a receipt line must say (Behaviour 33 and 39, as ticket #50 Behaviour 12, 14 and Addendum 1 Behaviour 38 revise
 * them): it opens with its time and shows no characters of the id. A known session ends "from session <session name>:
 * <outcome>"; a post whose session the log folder lacks ends "from a session not in the log folder", with no outcome text.
 */
function lineParts(line: string, prefix: string, name: string | null, outcome: string) {
  return {
    prefix: line.startsWith(prefix),
    tail: name === null ? line.endsWith('from a session not in the log folder') : line.endsWith(`from session ${name}: ${outcome}`),
    outcomeShown: line.includes(outcome),
    id: line.includes('3f2b1c9e'),
  };
}

/** The parts of a line said as Behaviour 38 words it, given whether the session is one the log folder holds. */
const said = (sessionName: string | null) => ({ prefix: true, tail: true, outcomeShown: sessionName !== null, id: false });

describe('receiptLine', () => {
  // A post that named a session the log folder does not hold carries no session name (the Receipt type).
  const hookRows: { outcome: string; sessionName: string | null }[] = [
    { outcome: 'read early', sessionName: SESSION_NAME },
    { outcome: 'ignored, route off', sessionName: SESSION_NAME },
    { outcome: 'no such session', sessionName: null },
  ];

  // Behaviour 33 quotes "Last hook received at <HH:MM:SS> from session <...>: <outcome>"; Behaviour 12: no id in visible text;
  // Behaviour 38: "from session <session name>: <outcome>", and for a session the log folder lacks "from a session not in
  // the log folder", with no outcome text after it.
  it.each(hookRows)('says Last hook received at 12:00:05 from the session, with outcome $outcome as Behaviour 38 words it, and no id', ({ outcome, sessionName }) => {
    const receipt: Receipt<string> = { at: AT, sessionId: FULL_ID, sessionName, outcome };

    expect(lineParts(receiptLine('hook', receipt, STARTED), 'Last hook received at 12:00:05', sessionName, outcome)).toEqual(said(sessionName));
  });

  // Behaviour 33 quotes "No hook received since cachewise started at <HH:MM>".
  it('says No hook received since cachewise started at 11:58 before any hook post', () => {
    expect(receiptLine('hook', null, STARTED)).toBe('No hook received since cachewise started at 11:58');
  });

  const statusLineRows: { outcome: string; sessionName: string | null }[] = [
    { outcome: 'kept', sessionName: SESSION_NAME },
    { outcome: 'no such session', sessionName: null },
  ];

  // Behaviour 39 quotes "Last status line report at <HH:MM:SS> from session <...>: <outcome>"; ticket #50 Behaviour 14:
  // the session is named by its session name, not by characters of its id; Behaviour 38: a session the log folder lacks
  // reads "from a session not in the log folder", with no outcome text after it.
  it.each(statusLineRows)('says Last status line report at 12:00:05 from the session, with outcome $outcome as Behaviour 38 words it, and no id', ({ outcome, sessionName }) => {
    const receipt: Receipt<string> = { at: AT, sessionId: FULL_ID, sessionName, outcome };

    expect(lineParts(receiptLine('statusLine', receipt, STARTED), 'Last status line report at 12:00:05', sessionName, outcome)).toEqual(said(sessionName));
  });

  // Behaviour 39 quotes "No status line report since cachewise started at <HH:MM>".
  it('says No status line report since cachewise started at 11:58 before any post', () => {
    expect(receiptLine('statusLine', null, STARTED)).toBe('No status line report since cachewise started at 11:58');
  });
});

describe('saysLine', () => {
  // Behaviour 38 quotes "Claude Code says (at <HH:MM:SS>): <5-minute | 1-hour> window, expires <HH:MM>".
  const warmRows: { window: Window; patch: Partial<StatusLineReport>; text: string }[] = [
    { window: '1h', patch: {}, text: 'Claude Code says (at 12:00:05): 1-hour window, expires 13:00' },
    {
      window: '5m',
      patch: { ttl: '5m', expiresAt: Date.parse('2026-12-08T12:05:00.000Z') },
      text: 'Claude Code says (at 12:00:05): 5-minute window, expires 12:05',
    },
  ];

  it.each(warmRows)('says $text for a warm $window report', ({ patch, text }) => {
    expect(saysLine(report(patch), NOW)).toBe(text);
  });

  // Behaviour 38: "... cold since <HH:MM>" once warm is false or expires_at has passed; the time is expires_at
  // when it has passed, otherwise the arrival time (12:00). Ledger Ruling S9: prefix and phrase asserted.
  const coldRows: { given: string; patch: Partial<StatusLineReport>; now: number; since: string }[] = [
    {
      given: 'warm true and expires_at passed',
      patch: { ttl: '5m', expiresAt: Date.parse('2026-12-08T12:04:00.000Z') },
      now: Date.parse('2026-12-08T12:10:00.000Z'),
      since: '12:04',
    },
    { given: 'warm false and expires_at in the future', patch: { warm: false, expiresAt: Date.parse('2026-12-08T12:30:00.000Z') }, now: NOW, since: '12:00' },
    { given: 'warm false and expires_at passed', patch: { warm: false, expiresAt: Date.parse('2026-12-08T11:58:00.000Z') }, now: NOW, since: '11:58' },
    { given: 'warm false and no expires_at', patch: { warm: false, expiresAt: null }, now: NOW, since: '12:00' },
  ];

  it.each(coldRows)('says cold since $since for $given', ({ patch, now, since }) => {
    const line = saysLine(report(patch), now);

    expect({
      prefix: line.startsWith('Claude Code says (at 12:00:05): '),
      coldSince: line.includes(`cold since ${since}`),
      expires: line.includes('expires '),
    }).toEqual({ prefix: true, coldSince: true, expires: false });
  });

  // Failure 44: an absent or unknown ttl shows "window not named"; an absent expires_at "expiry not named" (warm
  // judged from warm alone); "warmth not named" when warm and expires_at are both absent.
  const absentRows: { given: string; patch: Partial<StatusLineReport>; present: string[]; absent: string[] }[] = [
    { given: 'no window', patch: { ttl: null }, present: ['window not named', 'expires 13:00'], absent: [] },
    { given: 'no expiry and warm true', patch: { expiresAt: null }, present: ['expiry not named'], absent: ['cold since'] },
    { given: 'neither warmth nor expiry', patch: { warm: null, expiresAt: null }, present: ['warmth not named'], absent: [] },
  ];

  it.each(absentRows)('names what is not named for a report with $given', ({ patch, present, absent }) => {
    const line = saysLine(report(patch), NOW);

    expect({ missing: present.filter((text) => !line.includes(text)), unwanted: absent.filter((text) => line.includes(text)) }).toEqual({
      missing: [],
      unwanted: [],
    });
  });
});

describe('missesLine', () => {
  // Behaviour 38 quotes "no misses" when misses is 0.
  it('says no misses for misses 0', () => {
    expect(missesLine(report({ misses: 0 }))).toBe('no misses');
  });

  // Behaviour 38 quotes "<n> misses; last miss <HH:MM>: <cause>".
  it('says 3 misses; last miss 12:00: tools_changed', () => {
    const line = missesLine(report({ misses: 3, lastMissAt: LAST_MISS, lastMissCause: 'tools_changed' }));

    expect(line).toBe('3 misses; last miss 12:00: tools_changed');
  });

  // Behaviour 38: "A cause is shown as Claude Code's own label, never translated into a rewrite cause."
  it('shows a Claude Code cause label as given', () => {
    const line = missesLine(report({ misses: 3, lastMissAt: LAST_MISS, lastMissCause: 'system prompt changed' }));

    expect(line).toBe('3 misses; last miss 12:00: system prompt changed');
  });

  // Failure 43 quotes "last miss <HH:MM>, cause not named".
  const noCauseRows: { misses: number }[] = [{ misses: 1 }, { misses: 3 }];

  it.each(noCauseRows)('says last miss 12:00, cause not named for $misses misses with no last_miss_cause', ({ misses }) => {
    expect(missesLine(report({ misses, lastMissAt: LAST_MISS, lastMissCause: null }))).toContain('last miss 12:00, cause not named');
  });

  // Failure 43 quotes "<n> misses, time and cause not named".
  it('says 3 misses, time and cause not named with neither last_miss_at nor last_miss_cause', () => {
    expect(missesLine(report({ misses: 3, lastMissAt: null, lastMissCause: null }))).toContain('3 misses, time and cause not named');
  });

  // Ticket criterion 10 with misses 1; the count's own wording for 1 is not quoted (ledger matrix, ambiguous row).
  it('says time and cause not named for 1 miss with neither last_miss_at nor last_miss_cause', () => {
    expect(missesLine(report({ misses: 1, lastMissAt: null, lastMissCause: null }))).toContain('time and cause not named');
  });

  // Failure 44: "an absent misses leaves out the miss part of the line".
  it('gives no miss line for a report with no miss count', () => {
    expect(missesLine(report({ misses: null }))).toBeNull();
  });
});

describe('differs', () => {
  // Behaviour 38: the two windows differ, one says cold and the other not, or the expiries are more than 60 s
  // apart. Failure 44: only what both sides name is compared. The report is warm, 1-hour, expiring at 13:00.
  const rows: {
    given: string;
    patch: Partial<StatusLineReport>;
    own: { window: Window; expiresAt: number; isCold: boolean };
    expected: boolean;
  }[] = [
    { given: 'both sides agree', patch: {}, own: { window: '1h', expiresAt: EXPIRES_1H, isCold: false }, expected: false },
    { given: 'the windows differ', patch: {}, own: { window: '5m', expiresAt: EXPIRES_1H, isCold: false }, expected: true },
    { given: 'cachewise says cold and the report does not', patch: {}, own: { window: '1h', expiresAt: EXPIRES_1H, isCold: true }, expected: true },
    { given: 'the report says cold and cachewise does not', patch: { warm: false }, own: { window: '1h', expiresAt: EXPIRES_1H, isCold: false }, expected: true },
    {
      given: "the report's expiry has passed and cachewise says warm",
      patch: { expiresAt: NOW - MIN },
      own: { window: '1h', expiresAt: NOW - MIN, isCold: false },
      expected: true,
    },
    { given: 'the expiries are 60 s apart', patch: {}, own: { window: '1h', expiresAt: EXPIRES_1H + 60_000, isCold: false }, expected: false },
    { given: "the expiries are 61 s apart, cachewise's later", patch: {}, own: { window: '1h', expiresAt: EXPIRES_1H + 61_000, isCold: false }, expected: true },
    { given: "the expiries are 61 s apart, cachewise's earlier", patch: {}, own: { window: '1h', expiresAt: EXPIRES_1H - 61_000, isCold: false }, expected: true },
    { given: 'the report names no window', patch: { ttl: null }, own: { window: '5m', expiresAt: EXPIRES_1H, isCold: false }, expected: false },
    { given: 'the report names no expiry', patch: { expiresAt: null }, own: { window: '1h', expiresAt: EXPIRES_1H + 10 * MIN, isCold: false }, expected: false },
    {
      given: 'the report names neither warmth nor expiry',
      patch: { warm: null, expiresAt: null },
      own: { window: '1h', expiresAt: EXPIRES_1H, isCold: true },
      expected: false,
    },
  ];

  it.each(rows)('differs is $expected when $given', ({ patch, own, expected }) => {
    expect(differs(report(patch), own, NOW)).toBe(expected);
  });
});
