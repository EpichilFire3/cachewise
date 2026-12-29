import type { LeftBehind } from '../core/leftBehind';
import type { Money } from '../core/pricing';
import { POLICY_LABELS, replayHistory, type PolicyId, type ReplayResult, type SettingId } from '../core/replay';
import { NO_INPUTS, type CostInputs, type SessionView } from '../core/sessions';
import type { ReplayResponse } from '../server/app';
import { T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN, PRICES, replay, req, session } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { withoutPopovers } from './screens';
import { served } from './servedReplay';

// Histories for the Replay verdict, the ranked bars and the sentences of the two secondary charts (ticket
// #71). Either a real history is replayed, or the totals of a replayed one are set by hand, so that a cost
// sits exactly where the spec puts a bound. A real figure is hand-derived from PRICE (replayFixtures.ts).

export type ChoiceId = Exclude<PolicyId, 'actual'> | SettingId;

/** The labels, lower case as statementText.ts reads text. The settings rows' are those of replaySettings.test.ts. */
export const NAMES: Record<ChoiceId, string> = {
  all5m: POLICY_LABELS.all5m.toLowerCase(),
  all1h: POLICY_LABELS.all1h.toLowerCase(),
  fixedPings: POLICY_LABELS.fixedPings.toLowerCase(),
  smartKeepWarm: POLICY_LABELS.smartKeepWarm.toLowerCase(),
  subagentsOn1h: 'everything but the main conversation on the 1-hour window',
  mainOn1h: 'main conversation on the 1-hour window',
};

/** The served answer; with no left-behind figures given, its rows are empty. */
export const responseOf = (result: ReplayResult, leftBehind?: LeftBehind): ReplayResponse => ({ logDir: '/logs', found: true, replay: served(result, leftBehind) });

export interface Figure {
  /** The point cost; the range is that of an unverified price, 0.8 to 1.25 of it. */
  cost: number;
  /** Tokens written to the cache. */
  written: number;
  pings?: number;
}

export const ACTUAL: Figure = { cost: 100, written: 5_000_000 };

const moneyOf = ({ cost }: Figure): Money => ({ point: cost, low: cost * 0.8, high: cost * 1.25 });

const inputsOf = ({ written }: Figure): CostInputs => ({
  ...NO_INPUTS,
  tokens: { ...NO_INPUTS.tokens, write1h: written },
  pricedTokens: { ...NO_INPUTS.pricedTokens, write1h: written },
});

/** A priced replay whose actual is ACTUAL and whose choices cost what is given; one not given costs and writes as actual does, and sends no ping. */
export function costing(choices: Partial<Record<ChoiceId, Figure>>, counts: ReplayResult['counts'] = { breaks: 40, sessions: 3 }): ReplayResult {
  const base = replay();
  const figures: Partial<Record<PolicyId | SettingId, Figure>> = choices;
  const figureOf = (id: PolicyId | SettingId): Figure => figures[id] ?? ACTUAL;
  return {
    ...base,
    policies: base.policies.map((p) => ({ ...p, total: moneyOf(figureOf(p.id)), inputs: inputsOf(figureOf(p.id)), pings: figureOf(p.id).pings ?? 0 })),
    settings: base.settings.map((s) => ({ ...s, total: moneyOf(figureOf(s.id)), inputs: inputsOf(figureOf(s.id)) })),
    counts,
  };
}

/**
 * Two 5-minute writes of 1,200,000, 10 minutes apart, with no human prompt. Actual 1.5 twice = 3.00, 2,400,000
 * written. All 1-hour, and the main conversation on the 1-hour window: 2.4 and a warm read 0.12 = 2.52,
 * 1,200,000 written. Fixed pings: 1.5 + 2 x 0.12005 + 0.12 = 1.8601, 1,200,000 written.
 */
export const twoWrites = (): SessionView => session([req('msg_1', T0, { write5m: 1_200_000 }), req('msg_2', T0 + 10 * MIN, { write5m: 1_200_000 })]);

/** Two 5-minute writes of 50,000 on a model with no price. */
export const unpricedWrites = (): SessionView =>
  session([requestLine('msg_u1', T0, { write5m: 50_000 }), requestLine('msg_u2', T0 + 10 * MIN, { write5m: 50_000 })], [], 'sess-2');

export const replayed = (...sessions: SessionView[]): ReplayResult => replayHistory(sessions, PRICES);

export interface Section {
  heading: string;
  /** The markup from the end of the heading to the next heading, or to the end. */
  body: string;
}

/** The markup cut at its headings, popovers taken out; the heading text lower case. */
export function sectionsOf(markup: string): Section[] {
  const page = withoutPopovers(markup);
  const headings = [...page.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)];
  return headings.map((m, k) => ({
    heading: textOf(m[2] ?? '').trim(),
    body: page.slice((m.index ?? 0) + m[0].length, headings[k + 1]?.index ?? page.length),
  }));
}

/** The ranked bars of the markup, one list item each, cheapest first. */
export const barsIn = (markup: string): string[] => [...markup.matchAll(/<li\b[\s\S]*?<\/li>/g)].map((m) => m[0]).filter((item) => item.includes('rank-head'));

/** The body of the section with the heading. */
export function sectionUnder(markup: string, heading: string): string {
  const found = sectionsOf(markup).find((section) => section.heading === heading);
  if (found === undefined) throw new Error(`no heading reads "${heading}"`);
  return found.body;
}
