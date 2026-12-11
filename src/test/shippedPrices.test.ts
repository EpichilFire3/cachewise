import { afterEach, describe, expect, it } from 'vitest';
import type { SessionsResponse, SettingsResponse } from '../server/app';
import { assistant, getJson, loadFixture, oneSession, removeTempDirs, T0 } from './jsonl';

afterEach(removeTempDirs);

// The shipped price file, read through the app with an empty home folder (no user price file).
// Ticket #15: the cache-read multiplier of each model entry, 0.025x base input on claude-fable-5-2, 0.05x on
// claude-opus-5-5 and claude-sonnet-5-5, 0.1x on claude-haiku-5-5; and the checked date of the entries priced
// on 2026-12-11.

describe('GET /api/settings shipped price entries', () => {
  const readRows: { model: string; readMult: number }[] = [
    { model: 'claude-fable-5-2', readMult: 0.025 },
    { model: 'claude-opus-5-5', readMult: 0.05 },
    { model: 'claude-sonnet-5-5', readMult: 0.05 },
    { model: 'claude-haiku-5-5', readMult: 0.1 },
  ];

  it.each(readRows)('prices cache reads on $model at $readMult times base input', async ({ model, readMult }) => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0 })));

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.prices[model]?.readMult).toBeCloseTo(readMult, 9);
  });

  const checkedRows: { model: string }[] = [{ model: 'claude-fable-5-2' }, { model: 'claude-opus-5-5' }, { model: 'claude-sonnet-5-5' }];

  it.each(checkedRows)('dates the $model entry checked 2026-12-11', async ({ model }) => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0 })));

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.prices[model]?.checked).toBe('2026-12-11');
  });
});

// Ticket #15: a request with 1,000,000 cache-read tokens and no other tokens costs $0.20 on
// claude-opus-5-5, $0.20 on claude-fable-5-2 and $0.10 on claude-sonnet-5-5 (point figure).
describe('GET /api/sessions cost of cache reads at the shipped prices', () => {
  const costRows: { model: string; point: number }[] = [
    { model: 'claude-opus-5-5', point: 0.2 },
    { model: 'claude-fable-5-2', point: 0.2 },
    { model: 'claude-sonnet-5-5', point: 0.1 },
  ];

  it.each(costRows)('costs $point for 1,000,000 cache-read tokens on $model', async ({ model, point }) => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0, model, usage: { read: 1_000_000 } })));

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.sessions.map((s) => s.cost.point)).toEqual([expect.closeTo(point, 9)]);
  });
});
