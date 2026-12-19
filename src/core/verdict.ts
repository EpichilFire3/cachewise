// Pure: the cases of the Replay sentences, decided once for the server and the interface (spec Behaviour 2 to 5, 22, 23).
import type { Money } from './pricing';
import type { NextPingPoint } from './replayCharts';
import type { PolicyId, ReplayResult, SettingId } from './replay';
import type { CostInputs } from './sessions';

/** Two costs tie when they differ by at most this share of what was paid. */
export const TIE = 0.02;

/** A policy or settings row, priced as the Totals table prices it. */
export interface Choice {
  id: PolicyId | SettingId;
  label: string;
  total: Money;
  inputs: CostInputs;
  /** Needs pings, which cachewise does not send, so it cannot be set. */
  isPing: boolean;
  pings: number;
}

const isPingPolicy = (id: PolicyId): boolean => id === 'fixedPings' || id === 'smartKeepWarm';

/** Every policy but actual, in the Totals table's order. */
export const policyChoices = ({ policies }: Pick<ReplayResult, 'policies'>): Choice[] =>
  policies.filter((p) => p.id !== 'actual').map((p) => ({ ...p, isPing: isPingPolicy(p.id) }));

export const settingChoices = ({ settings }: Pick<ReplayResult, 'settings'>): Choice[] => settings.map((s) => ({ ...s, isPing: false, pings: 0 }));

/** A ping policy that sent no ping takes no part in the verdict and is never named, though its line is still drawn and can tie. */
const isSent = (c: Choice): boolean => !c.isPing || c.pings > 0;

interface Extreme {
  /** The furthest choice and every choice that ties with it, furthest first; empty when the furthest is not more than a tie from actual. */
  group: Choice[];
  /** The members of the group that are more than a tie from actual. */
  winners: Choice[];
}

/** The choices furthest below actual (`below`) or above it, with the ties among them. */
function furthest(pool: Choice[], actual: number, below: boolean): Extreme {
  const tie = TIE * actual;
  const gain = (c: Choice): number => (below ? actual - c.total.point : c.total.point - actual);
  const sorted = [...pool].sort((a, b) => gain(b) - gain(a));
  const [first] = sorted;
  if (!first || gain(first) <= tie) return { group: [], winners: [] };
  const group = sorted.filter((c) => gain(first) - gain(c) <= tie);
  return { group, winners: group.filter((c) => gain(c) > tie) };
}

type VerdictCase = 'as-cheap' | 'cheapest' | 'as-cheap-as-any' | 'tie';

export interface Verdict {
  kind: VerdictCase;
  /** The choices the sentence names; none when what was done was as cheap as any. */
  named: Choice[];
  /** The named choice whose difference the sentence gives: the cheapest of them. */
  lead: Choice | null;
  /** Only when every named choice sends pings: the cache windows to say next, none when no window beats actual. */
  windows: Choice[] | null;
}

/** The verdict over every choice but actual, by point cost (Behaviour 3, 4). */
export function replayVerdict(choices: Choice[], actual: Money): Verdict {
  const sent = choices.filter(isSent);
  const { group, winners } = furthest(sent, actual.point, true);
  if (group.length === 0) return { kind: 'as-cheap', named: [], lead: null, windows: null };
  const settable = winners.filter((c) => !c.isPing);
  const named = settable.length > 0 ? settable : winners;
  const kind = group.length === 1 ? 'cheapest' : named.length === 1 ? 'as-cheap-as-any' : 'tie';
  const windows = named.every((c) => c.isPing) ? furthest(sent.filter((c) => !c.isPing), actual.point, true).winners : null;
  return { kind, named, lead: named[0] ?? null, windows };
}

export interface BuildUpSide {
  /** The group has more than one member, so none is called lowest or highest outright. */
  isAmong: boolean;
  named: Choice[];
}

/** The policies furthest below and above actual at the end of the cumulative lines, each side null when none is more than a tie away (Behaviour 22). */
export function buildUp(policies: Choice[], actual: Money): { lowest: BuildUpSide | null; highest: BuildUpSide | null } {
  const side = (below: boolean): BuildUpSide | null => {
    // Ties are worked over every line the chart draws, the unsent ping policy's included; only the names leave it out.
    const { group, winners } = furthest(policies, actual.point, below);
    const named = winners.filter(isSent);
    return named.length === 0 ? null : { isAmong: group.length > 1, named };
  };
  return { lowest: side(true), highest: side(false) };
}

type PingWorth = { kind: 'never' } | { kind: 'always' } | { kind: 'until'; minutes: number };

/** When the value of the next ping first falls to zero or below, once it has been above it (Behaviour 23). */
export function pingWorth(curve: NextPingPoint[]): PingWorth {
  const first = curve.findIndex((p) => p.value > 0);
  if (first < 0) return { kind: 'never' };
  const end = curve.slice(first).find((p) => p.value <= 0);
  return end ? { kind: 'until', minutes: end.minutes } : { kind: 'always' };
}
