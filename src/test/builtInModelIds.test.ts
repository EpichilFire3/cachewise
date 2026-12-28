import { afterEach, describe, expect, it } from 'vitest';
import { wakeCostsOf } from '../core/live';
import { replayHistory } from '../core/replay';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import type { SessionsResponse } from '../server/app';
import { getJson, humanPrompt, jsonl, loadFixture, oneSession, onlySessionDetail, removeTempDirs, SEC, T0 } from './jsonl';
import { liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { modelLine, noModelLine } from './modelLines';
import { MIN, policy, PREFIX, PRICES, req, session } from './replayFixtures';

// Ticket #18 (no spec; the ticket body is the authority). A model id naming a built-in property of a
// plain object is priced exactly like a model id with no price entry, in session costs, wake costs, the
// replay and what What-if draws from it; a model that is not a string is the unknown model. PRICES prices only model-r
// at $1 per million input tokens, verified, so a priced 1,000,000-token input costs exactly 1.

afterEach(async () => {
  await removeTempDirs();
});

const M = 1_000_000;

/** The ticket names constructor, toString and __proto__; hasOwnProperty is another of its class. */
const BUILT_INS: { model: string }[] = [{ model: 'constructor' }, { model: 'toString' }, { model: '__proto__' }, { model: 'hasOwnProperty' }];

function build(lines: string[], subagents: string[][] = []): SessionView {
  return buildSession(
    'sess-1',
    'proj-a',
    parseTranscript(jsonl(...lines)),
    subagents.map((runLines, i) => ({ id: `agent-${i}`, parsed: parseTranscript(jsonl(...runLines)) })),
    PRICES,
  ).view;
}

function money(value: number) {
  return { point: expect.closeTo(value, 9), low: expect.closeTo(value, 9), high: expect.closeTo(value, 9) };
}

/** Paths of the numbers under value that bad picks out. */
function numbersWhere(value: unknown, bad: (n: number) => boolean, path = '$'): string[] {
  if (typeof value === 'number') return bad(value) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v: unknown, i) => numbersWhere(v, bad, `${path}[${i}]`));
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => numbersWhere(v, bad, `${path}.${k}`));
  return [];
}

const notFinite = (n: number) => !Number.isFinite(n);

describe('buildSession with a built-in model id', () => {
  /** A priced 1,000,000-token input at T0, then the same input under the built-in model id 10 s later. */
  function mixed(model: string): string[] {
    return [req('msg_1', T0, { input: M }), modelLine('msg_2', T0 + 10 * SEC, model, { input: M })];
  }

  it.each(BUILT_INS)('gives a request whose model id is $model no price', ({ model }) => {
    const view = build(mixed(model));

    expect(view.timelines[0]?.requests[1]?.cost).toBeNull();
  });

  it.each(BUILT_INS)('leaves a request whose model id is $model out of the session cost', ({ model }) => {
    const view = build(mixed(model));

    expect(view.cost).toEqual(money(1));
  });

  it.each(BUILT_INS)('counts a request whose model id is $model as unpriced', ({ model }) => {
    const view = build(mixed(model));

    expect(view.unpriced).toBe(1);
  });

  it.each(BUILT_INS)('keeps no price for the model id $model among the session prices', ({ model }) => {
    const view = build(mixed(model));

    expect(Object.keys(view.prices)).toEqual(['model-r']);
  });

  it.each(BUILT_INS)('leaves a subagent run request whose model id is $model out of the run cost', ({ model }) => {
    const view = build([req('msg_1', T0, { input: M })], [[modelLine('msg_a', T0 + SEC, model, { input: M })]]);

    expect(view.subagents[0]?.cost).toEqual(money(0));
  });
});

describe('wakeCostsOf with a built-in model id', () => {
  it.each(BUILT_INS)('gives no wake costs when the last request has the model id $model', ({ model }) => {
    const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_0', T0 - 30 * SEC, WAKE_1H), liveReq('msg_1', T0, WAKE_1H, 'end_turn', model)]);

    expect(wakeCostsOf(view)).toBeNull();
  });
});

describe('replayHistory with a built-in model id', () => {
  /**
   * A priced reply writing 100,000 tokens for 1 hour at T0 (0.2 at $1 per million x2), then two replies
   * under the built-in model id after away gaps of 10 and 20 minutes.
   */
  function history(model: string): SessionView[] {
    return [
      session([
        humanPrompt(T0 - SEC),
        req('msg_0', T0, { write1h: PREFIX }, 'end_turn'),
        humanPrompt(T0 + 10 * MIN),
        modelLine('msg_1', T0 + 10 * MIN + SEC, model, { read: PREFIX }, 'end_turn'),
        humanPrompt(T0 + 30 * MIN),
        modelLine('msg_2', T0 + 30 * MIN + SEC, model, { read: PREFIX }, 'end_turn'),
      ]),
    ];
  }

  it.each(BUILT_INS)('keeps every replay total finite with requests whose model id is $model', ({ model }) => {
    const result = replayHistory(history(model), PRICES);

    const totals = {
      policies: result.policies.map((p) => p.total),
      settings: result.settings.map((s) => s.total),
      noCaching: result.noCaching.total,
    };
    expect(numbersWhere(totals, notFinite)).toEqual([]);
  });

  it.each(BUILT_INS)('leaves requests whose model id is $model out of the actual total', ({ model }) => {
    const result = replayHistory(history(model), PRICES);

    expect(policy(result, 'actual').total).toEqual(money(0.2));
  });

  it.each(BUILT_INS)('gives What-if its breaks and its median prefix without NaN for requests whose model id is $model', ({ model }) => {
    const { breaks, median } = replayHistory(history(model), PRICES);

    expect({ breaks: breaks.length, median: median?.tokens, notNumbers: numbersWhere({ breaks, median }, Number.isNaN) }).toEqual({ breaks: 2, median: PREFIX, notNumbers: [] });
  });
});

describe('GET /api/sessions with a built-in model id', () => {
  function onlyBuiltIn(model: string) {
    return oneSession(humanPrompt(T0 - SEC), modelLine('msg_1', T0, model, { input: M }, 'end_turn'));
  }

  it.each(BUILT_INS)('totals the sessions at zero cost when the only request has the model id $model', async ({ model }) => {
    const loaded = await loadFixture(onlyBuiltIn(model));

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.totals.cost).toEqual({ point: 0, low: 0, high: 0 });
  });

  it.each(BUILT_INS)('counts the request whose model id is $model as unpriced in the totals', async ({ model }) => {
    const loaded = await loadFixture(onlyBuiltIn(model));

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.totals.unpriced).toBe(1);
  });
});

describe('GET /api/sessions/:id with a built-in model id', () => {
  it.each(BUILT_INS)('serves no cost for a request whose model id is $model', async ({ model }) => {
    const loaded = await loadFixture(oneSession(humanPrompt(T0 - SEC), modelLine('msg_1', T0, model, { input: M }, 'end_turn')));

    const detail = await onlySessionDetail(loaded);

    expect(detail.timelines[0]?.requests[0]?.cost).toBeNull();
  });
});

describe('parseTranscript model ids', () => {
  // The ticket: "Accept a model id only when it is a string, treating anything else as the unknown model".
  // The unknown model is what a request with no model field gets (Ruling: the unknown model).
  const rows: { name: string; model: unknown }[] = [
    { name: 'an object model', model: { id: 'model-r' } },
    { name: 'a number model', model: 42 },
    { name: 'an array model', model: ['model-r'] },
    { name: 'a boolean model', model: true },
    { name: 'a null model', model: null },
  ];

  it.each(rows)('reads $name as the unknown model', ({ model }) => {
    const parsed = parseTranscript(jsonl(noModelLine('msg_0', T0), modelLine('msg_1', T0 + SEC, model, { input: 10, output: 5 })));

    const [absent, odd] = parsed.requests;
    expect(typeof odd?.model).toBe('string');
    expect(odd?.model).toBe(absent?.model);
  });
});
