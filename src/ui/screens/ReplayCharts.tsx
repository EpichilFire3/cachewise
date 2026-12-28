import { Fragment, type ComponentProps } from 'react';
import type { Break } from '../../core/breaks';
import { MINUTE, pingTokens } from '../../core/keepWarm';
import type { Money } from '../../core/pricing';
import type { ReplayResult } from '../../core/replay';
import type { Charts, MedianPrefix } from '../../core/replayCharts';
import { tokenTotal } from '../../core/sessions';
import { policyChoices, settingChoices } from '../../core/verdict';
import { BreakDots } from '../components/BreakDots';
import type { AxisDot, DotKind } from '../components/TimeAxis';
import { ZoneStrip, type ZoneBar } from '../components/ZoneStrip';
import { isPingExplained, PING_EXPLAINED } from './ReplaySentences';
import { LineChart } from '../components/LineChart';
import { PolicyBars, type RankedBar } from '../components/PolicyBars';
import { formatMinutes, ZONE_NAMES, ZONE_SHORT, zoneRange } from '../lib/format';
import { costStatement, difference, differenceAmount, differenceEnds, differenceRange, differenceSentence, exactTokens, formatDayTime, formatDuration, fullDifference, shortDifference, usd } from '../../core/wording';
import { Statement } from '../components/Figure';

const PING_POLICIES = 'Fixed pings go out every 4.5 minutes while you are away. Smart keep-warm sends one only while your past breaks make it likely to pay for itself.';

type ChartSeries = ComponentProps<typeof LineChart>['series'][number];

/** A chart's y values are point figures, so their statements show one dollar figure. */
const pointMoney = (n: number): Money => ({ point: n, low: n, high: n });

/** Each policy's cumulative cost less actual's at the sampled times, actual being the zero line (Behaviour 22). */
export function CumulativeChart({ replay }: { replay: ReplayResult }) {
  const series: ChartSeries[] = replay.policies.map(({ id, label }) => ({
    id,
    label: id === 'actual' ? `${label} (zero line)` : label,
    points: replay.cumulative.map((p) => {
      const [row, actual] = [{ total: pointMoney(p.costs[id]), inputs: p.inputs[id] }, { total: pointMoney(p.costs.actual), inputs: p.inputs.actual }];
      const diff = difference(row, actual);
      return { x: p.ts, y: diff.cost.point, value: shortDifference(diff), tip: '' };
    }),
  }));
  return <LineChart title="Cumulative cost less actual's per policy" series={series} formatX={formatDayTime} formatY={usd} />;
}

/** Every choice but actual as a ranked bar, cheapest first, from the same differences the Totals table prints (Behaviour 6, 7). */
export function PolicyBarsChart({ replay }: { replay: ReplayResult }) {
  const actual = replay.policies.find((p) => p.id === 'actual');
  const bars = [...policyChoices(replay), ...settingChoices(replay)]
    .map((c) => ({ c, diff: difference(c, actual) }))
    .sort((a, b) => a.diff.cost.point - b.diff.cost.point)
    .map(({ c, diff }): RankedBar => {
      const [low, high] = differenceEnds(diff);
      return {
        key: c.id,
        name: c.label,
        note: c.isPing ? 'needs pings, which cachewise does not send' : null,
        isOutline: c.isPing,
        // A bar is under no column header, so it says it is an estimate itself; nothing either way has no direction to word.
        text: diff.cost.point === 0 ? shortDifference(diff) : differenceAmount(diff),
        value: diff.cost.point,
        low,
        high,
        full: fullDifference(diff),
        rangeText: differenceSentence(diff, true),
        tip: differenceRange(diff) ? `${differenceRange(diff)}.` : '',
      };
    });
  // The sentence of Behaviour 47 opens the caption when the verdict panel did not already say what a ping is.
  const caption = `${isPingExplained(replay) ? '' : `${PING_EXPLAINED} `}${PING_POLICIES}`;
  return <PolicyBars title="Difference from what you did, by policy" bars={bars} caption={caption} />;
}

const kindOf = (b: Break): DotKind => (b.busy ? 'busy' : b.isColdReturn ? 'cold' : 'warm');

const KIND_WORDS: Record<DotKind, string> = { warm: 'warm return', cold: 'cold return', busy: 'busy break' };

/** Every break as a dot of the shared axis: its length, when it ended, its session, whether it was busy, and whether it came back cold with the tokens re-read (Behaviour 19). */
function axisDots(breaks: Break[]): AxisDot[] {
  return breaks.map((b, i) => {
    const length = formatDuration(b.durationMs);
    return {
      key: `break-${i}`,
      minutes: b.durationMs / MINUTE,
      kind: kindOf(b),
      name: `${length} break, ${KIND_WORDS[kindOf(b)]}`,
      facts: [
        `${length} break in ${b.session}`,
        `ended ${formatDayTime(b.end)}`,
        b.busy ? 'busy: a background task was running during it' : 'not busy',
        b.isColdReturn ? `came back to a cold cache: ${exactTokens(b.tokens)} re-read from scratch` : 'did not come back to a cold cache',
      ].join('\n'),
    };
  });
}

const busyColdCount = (breaks: Break[]): number => breaks.filter((b) => b.busy && b.isColdReturn).length;

/** How often the history outlasted the cache: one dot per break on the shared axis, with rules at 5 minutes and 1 hour (Behaviour 17 to 19). */
export function OutlastChart({ breaks }: { breaks: Break[] }) {
  return <BreakDots title="Breaks by length" dots={axisDots(breaks)} busyCold={busyColdCount(breaks)} />;
}

/** One cost of a zone: the tokens its pings and its return price, and the dollars. */
interface ZoneCost {
  tokens: number;
  cost: Money;
}

/** Each zone worded for the strip and for the list under it: its cost, or its lowest and highest when the cost changes within it. */
function zoneRows(charts: Charts, median: MedianPrefix): (ZoneBar & { costs: ZoneCost[] })[] {
  const { tokens } = median;
  const ping = tokenTotal(pingTokens(tokens));
  return charts.zones.map((z, i) => {
    const sent = (pings: number): number => (z.action === 'pings' ? pings : 0);
    const at = (end: 0 | 1): ZoneCost => ({ tokens: tokens + sent(z.pings[end]) * ping, cost: pointMoney(z.costs[end]) });
    const costs = z.costs[0] === z.costs[1] ? [at(0)] : [at(0), at(1)];
    return {
      key: `zone-${i}`,
      action: z.action,
      number: i + 1,
      name: ZONE_SHORT[z.action],
      fromMin: z.fromMin,
      toMin: z.toMin,
      text: `${i + 1}. ${ZONE_NAMES[z.action]}, ${zoneRange(z)}`,
      cost: costs.map((c) => costStatement(c.tokens, c.cost, { exact: true })).join(' to '),
      costs,
    };
  });
}

/** The zones of what to do for a gap this long, with every break as a dot on them (Behaviour 11 to 14). */
export function ZonesChart({ charts, breaks, median }: { charts: Charts; breaks: Break[]; median: MedianPrefix }) {
  return <ZoneStrip title="What to do for a gap this long" zones={zoneRows(charts, median)} dots={axisDots(breaks)} busyCold={busyColdCount(breaks)} />;
}

/** A numbered list of every zone: its range, its action and its cost, or its lowest to highest cost when the cost changes within it (Behaviour 13). */
export function ZoneList({ charts, median }: { charts: Charts; median: MedianPrefix }) {
  return (
    <ol>
      {zoneRows(charts, median).map((z) => (
        <li key={z.key}>
          {z.text.replace(/^\d+\. /, '')}:{' '}
          {z.costs.map((c, i) => (
            <Fragment key={i}>
              {i > 0 && ' to '}
              <Statement tokens={c.tokens} cost={c.cost} />
            </Fragment>
          ))}
        </li>
      ))}
    </ol>
  );
}

export function NextPingChart({ charts }: { charts: Charts }) {
  const series: ChartSeries[] = [{ id: 'value', label: 'P x penalty - ping cost', points: charts.nextPing.map((p) => ({ x: p.minutes, y: p.value, tip: '' })) }];
  return <LineChart title="Value of the next ping against time away" series={series} formatX={formatMinutes} formatY={usd} zeroLine />;
}
