// Pure: which setting a person could turn on today would have been cheaper than what they did, with a 2% tie (spec Behaviour 54 to 58).
import type { Money } from './pricing';
import type { PolicyResult, ReplayResult, SettingId, SettingResult } from './replay';
import type { CostInputs } from './sessions';
import { difference, differenceEnds, type Priced } from './wording';

/** Two costs tie when they differ by at most this share of what was paid. */
export const TIE = 0.02;

/** A setting that can be turned on, priced over the history. */
export interface Option {
  id: SettingId | 'all1h' | 'all5m';
  name: string;
  total: Money;
  inputs: CostInputs;
  /** The lines to put in Claude Code's settings file. */
  setting: string;
  minVersion: string;
  /** What else the setting covers besides what its name says; null when nothing. */
  covers: string | null;
}

export interface Comparison {
  /** The main chat, the helpers and everything on 1-hour; everything on 5-minute too, only when that beats what was paid. */
  options: Option[];
  /** The cheapest option that beats what was paid; null when none does. */
  winner: { option: Option; saved: Money; share: number } | null;
  /** What keep-warm pings would have saved, when they beat the cheapest option; null otherwise. */
  pingSaved: Money | null;
}

/** What `row` would have saved: what was paid against it, the smaller end first. */
const savedBy = (row: Priced, actual: Priced): Money => {
  const diff = difference(actual, row);
  const [low, high] = differenceEnds(diff);
  return { point: diff.cost.point, low, high };
};

export function compareOptions({ policies, settings }: Pick<ReplayResult, 'policies' | 'settings'>): Comparison {
  const policy = (id: PolicyResult['id']) => policies.find((p) => p.id === id) as PolicyResult;
  const row = (id: SettingId) => settings.find((s) => s.id === id) as SettingResult;
  const actual = policy('actual');
  const paid = actual.total.point;
  const tie = TIE * paid;
  const [main, helpers] = [row('mainOn1h'), row('subagentsOn1h')];
  const everything = (id: 'all1h' | 'all5m', name: string, lines: string): Option => {
    const { total, inputs } = policy(id);
    return { id, name, total, inputs, setting: lines, minVersion: main.minVersion, covers: null };
  };
  const both = `${main.setting},\n${helpers.setting}`;
  const option = ({ label, ...rest }: SettingResult): Option => ({ ...rest, name: label });
  const options = [option(main), option(helpers), everything('all1h', '1-hour cache: everything', both)];
  if (paid - policy('all5m').total.point > tie) options.push(everything('all5m', '5-minute cache: everything', both.replaceAll('"1h"', '"5m"')));

  // Listed order wins an exact tie: with no helper, "everything" costs what "main chat" does and asks for one line more.
  const best = options.reduce((a, b) => (b.total.point < a.total.point ? b : a));
  const saved = savedBy(best, actual);
  const winner = saved.point > tie ? { option: best, saved, share: saved.point / paid } : null;

  const sent = [policy('fixedPings'), policy('smartKeepWarm')].filter((p) => p.pings > 0);
  const ping = sent.sort((a, b) => a.total.point - b.total.point)[0];
  const isPingCheaper = ping !== undefined && best.total.point - ping.total.point > tie && ping.total.point < paid;
  return { options, winner, pingSaved: isPingCheaper ? savedBy(ping, actual) : null };
}
