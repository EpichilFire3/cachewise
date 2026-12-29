import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { missesLine, type StatusLineReport } from '../core/statusLine';

// Spec ui-declutter-and-cache-actions Addendum 1, Failure 18: "A count of one miss reads "1 miss"." The rest of each line,
// and the counts above one, are in statusLineWording.test.ts. TZ is pinned.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const AT = Date.parse('2026-12-08T12:00:00.000Z');

const report = (patch: Partial<StatusLineReport>): StatusLineReport => ({
  ttl: '1h',
  warm: true,
  expiresAt: AT + 3_600_000,
  requests: 12,
  misses: 1,
  lastMissAt: null,
  lastMissCause: null,
  missCauses: [],
  at: AT,
  ...patch,
});

describe('a count of one miss', () => {
  const rows: { what: string; patch: Partial<StatusLineReport>; text: string }[] = [
    { what: 'with its time and cause', patch: { lastMissAt: AT, lastMissCause: 'tools_changed' }, text: '1 miss; last miss 12:00: tools_changed' },
    { what: 'with its time alone', patch: { lastMissAt: AT }, text: '1 miss; last miss 12:00, cause not named' },
    { what: 'with neither', patch: {}, text: '1 miss, time and cause not named' },
  ];

  it.each(rows)('reads 1 miss $what', ({ patch, text }) => {
    expect(missesLine(report(patch))).toContain(text);
  });
});
