import { describe, expect, it } from 'vitest';
import { parseReport, type StatusLineReport } from '../core/statusLine';

// Spec cachewise-others Addendum 1, Behaviour 37 (the report holds only ttl, warm, expires_at, requests,
// misses, last_miss_at, last_miss_cause, miss_causes and the arrival time; every other key is dropped) and
// Failure 44 (a field of the wrong type is absent; a ttl other than "5m" or "1h" is not named; a label is
// kept only at most 40 characters of letters, digits, `_`, `-` and spaces; miss_causes keeps its first 20
// entries in the order they arrived). prompt_cache times are epoch seconds, the report's are ms, and
// miss_causes is an object of label to count (ledger Ruling S8).

/** When the report reached the server. */
const AT = Date.parse('2026-12-08T12:00:05.000Z');

/** A whole prompt_cache: 2026-12-08T13:00:00Z is 1,796,734,800 s; 12:00:30Z is 1,796,731,230 s. */
const VALID: Record<string, unknown> = {
  ttl: '1h',
  warm: true,
  expires_at: 1_796_734_800,
  requests: 12,
  misses: 3,
  last_miss_at: 1_796_731_230,
  last_miss_cause: 'tools_changed',
  miss_causes: { tools_changed: 2, model_changed: 1 },
};

describe('parseReport', () => {
  it('keeps only the listed fields of prompt_cache with times in ms', () => {
    const kept = parseReport({ ...VALID, context_tokens: 999, model: 'model-w', cwd: '/work/my app' }, AT);

    expect(kept).toEqual({
      ttl: '1h',
      warm: true,
      expiresAt: Date.parse('2026-12-08T13:00:00.000Z'),
      requests: 12,
      misses: 3,
      lastMissAt: Date.parse('2026-12-08T12:00:30.000Z'),
      lastMissCause: 'tools_changed',
      missCauses: [
        { cause: 'tools_changed', count: 2 },
        { cause: 'model_changed', count: 1 },
      ],
      at: AT,
    });
  });

  // Failure 44: "A prompt_cache field of the wrong type is treated as absent." Key missing, null, wrong type.
  const wrongRows: { field: string; name: string; value: unknown; key: keyof StatusLineReport }[] = [
    { field: 'ttl', name: 'a number', value: 5, key: 'ttl' },
    { field: 'ttl', name: 'null', value: null, key: 'ttl' },
    { field: 'warm', name: 'the string true', value: 'true', key: 'warm' },
    { field: 'warm', name: 'the number 1', value: 1, key: 'warm' },
    { field: 'warm', name: 'null', value: null, key: 'warm' },
    { field: 'expires_at', name: 'a numeric string', value: '1796734800', key: 'expiresAt' },
    { field: 'expires_at', name: 'a boolean', value: true, key: 'expiresAt' },
    { field: 'requests', name: 'a numeric string', value: '12', key: 'requests' },
    { field: 'misses', name: 'a numeric string', value: '3', key: 'misses' },
    { field: 'misses', name: 'a boolean', value: true, key: 'misses' },
    { field: 'last_miss_at', name: 'a clock string', value: '12:00', key: 'lastMissAt' },
    { field: 'last_miss_cause', name: 'a number', value: 7, key: 'lastMissCause' },
    { field: 'last_miss_cause', name: 'an array', value: ['tools_changed'], key: 'lastMissCause' },
  ];

  it.each(wrongRows)('treats $field of $name as absent', ({ field, value, key }) => {
    expect(parseReport({ ...VALID, [field]: value }, AT)[key]).toBeNull();
  });

  const missingRows: { field: string; key: keyof StatusLineReport }[] = [
    { field: 'ttl', key: 'ttl' },
    { field: 'warm', key: 'warm' },
    { field: 'expires_at', key: 'expiresAt' },
    { field: 'requests', key: 'requests' },
    { field: 'misses', key: 'misses' },
    { field: 'last_miss_at', key: 'lastMissAt' },
    { field: 'last_miss_cause', key: 'lastMissCause' },
  ];

  it.each(missingRows)('treats a missing $field as absent', ({ field, key }) => {
    const promptCache = Object.fromEntries(Object.entries(VALID).filter(([name]) => name !== field));

    expect(parseReport(promptCache, AT)[key]).toBeNull();
  });

  const causesWrongRows: { name: string; value: unknown }[] = [
    { name: 'a string', value: 'tools_changed' },
    { name: 'an array', value: ['tools_changed'] },
    { name: 'null', value: null },
  ];

  it.each(causesWrongRows)('keeps no miss causes for a miss_causes of $name', ({ value }) => {
    expect(parseReport({ ...VALID, miss_causes: value }, AT).missCauses).toEqual([]);
  });

  // Failure 44: "An absent ttl, or one other than "5m" or "1h", shows "window not named"."
  const ttlRows: { ttl: string; kept: string | null }[] = [
    { ttl: '5m', kept: '5m' },
    { ttl: '1h', kept: '1h' },
    { ttl: '10m', kept: null },
    { ttl: '1H', kept: null },
    { ttl: '', kept: null },
  ];

  it.each(ttlRows)('reads a ttl of "$ttl" as $kept', ({ ttl, kept }) => {
    expect(parseReport({ ...VALID, ttl }, AT).ttl).toBe(kept);
  });

  // Failure 44: warm false is a value, not absence.
  it('keeps warm false', () => {
    expect(parseReport({ ...VALID, warm: false }, AT).warm).toBe(false);
  });

  // Failure 44: a label is kept only when it is at most 40 characters of letters, digits, `_`, `-` and spaces.
  const keptLabels: { name: string; label: string }[] = [
    { name: '40 letters', label: 'abcdefghijabcdefghijabcdefghijabcdefghij' },
    { name: 'letters, digits, underscore, hyphen and spaces', label: 'tools changed_x-1' },
  ];

  it.each(keptLabels)('keeps a last_miss_cause of $name', ({ label }) => {
    expect(parseReport({ ...VALID, last_miss_cause: label }, AT).lastMissCause).toBe(label);
  });

  const refusedLabels: { name: string; label: string }[] = [
    { name: '41 letters', label: 'abcdefghijabcdefghijabcdefghijabcdefghijk' },
    { name: 'a full stop', label: 'tools.changed' },
    { name: 'a slash', label: 'tools/changed' },
    { name: 'an exclamation mark', label: 'tools changed!' },
    { name: 'a tab', label: 'tools\tchanged' },
    { name: 'a newline', label: 'tools\nchanged' },
    { name: 'an HTML tag', label: '<b>tools</b>' },
  ];

  it.each(refusedLabels)('counts a last_miss_cause with $name as not named', ({ label }) => {
    expect(parseReport({ ...VALID, last_miss_cause: label }, AT).lastMissCause).toBeNull();
  });

  // Failure 44: a miss_causes key is a label too; one over 40 characters counts as not named.
  it('leaves a miss_causes key over 40 characters out of the named causes', () => {
    const longKey = 'abcdefghijabcdefghijabcdefghijabcdefghijk';

    const causes = parseReport({ ...VALID, miss_causes: { tools_changed: 2, [longKey]: 1 } }, AT).missCauses.map((c) => c.cause);

    expect(causes).not.toContain(longKey);
  });

  // Failure 44: "miss_causes keeps its first 20 entries in the order they arrived." The labels are in no
  // sorted order, so a sort would show.
  const ARRIVED = [
    'tools_changed',
    'model_changed',
    'system_prompt_changed',
    'ttl_expired',
    'cache_evicted',
    'mcp_servers_changed',
    'compaction',
    'agent_switch',
    'prompt_rewrite',
    'zeta',
    'beta',
    'gamma',
    'delta',
    'epsilon',
    'eta',
    'theta',
    'iota',
    'kappa',
    'lambda',
    'mu',
    'alpha',
  ];
  const FIRST_20 = [
    'tools_changed',
    'model_changed',
    'system_prompt_changed',
    'ttl_expired',
    'cache_evicted',
    'mcp_servers_changed',
    'compaction',
    'agent_switch',
    'prompt_rewrite',
    'zeta',
    'beta',
    'gamma',
    'delta',
    'epsilon',
    'eta',
    'theta',
    'iota',
    'kappa',
    'lambda',
    'mu',
  ];

  const countRows: { given: number; labels: string[]; kept: string[] }[] = [
    { given: 20, labels: FIRST_20, kept: FIRST_20 },
    { given: 21, labels: ARRIVED, kept: FIRST_20 },
  ];

  it.each(countRows)('keeps the first 20 of $given miss causes in arrival order', ({ labels, kept }) => {
    const missCauses = Object.fromEntries(labels.map((label) => [label, 1]));

    expect(parseReport({ ...VALID, miss_causes: missCauses }, AT).missCauses.map((c) => c.cause)).toEqual(kept);
  });
});
