import type { ComponentProps } from 'react';
import type { Break } from '../../core/breaks';
import { MINUTE, pingTokens } from '../../core/keepWarm';
import type { Money } from '../../core/pricing';
import type { ReplayResult } from '../../core/replay';
import type { Charts, MedianPrefix, Zone, ZoneAction } from '../../core/replayCharts';
import { tokenTotal } from '../../core/sessions';
import { policyChoices, settingChoices } from '../../core/verdict';
import { BreakDots } from '../components/BreakDots';
import type { AxisDot, DotKind } from '../components/TimeAxis';
import { ZoneStrip, type ZoneBar } from '../components/ZoneStrip';
import { isPingExplained, PING_EXPLAINED } from './ReplaySentences';
import { Tip } from '../components/Tip';
import { LineChart } from '../components/LineChart';
import { PolicyBars, type RankedBar } from '../components/PolicyBars';
import { costTip, differenceTip, formatMinutes, PREFIX_TIP, priceTip, ZONE_NAMES, ZONE_SHORT, zoneRange } from '../lib/format';
import { costStatement, difference, differenceEnds, differenceSentence, formatCompactTokens, formatDayTime, formatDuration, formatTime, formatTokens, perMillion, shortDifference, usd, usdScale } from '../../core/wording';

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
      const value = shortDifference(diff);
      return {
        x: p.ts,
        y: diff.cost.point,
        value,
        tip: costTip(
          `${label}: ${value}, its cumulative cost less actual's, by ${formatTime(p.ts)}\n${usd(p.costs[id])} less actual's ${usd(p.costs.actual)}: the sum of its priced requests${id === 'actual' ? '' : ' and pings, re-priced under the policy'}, up to this time`,
          p.inputs[id],
        ),
      };
    }),
  }));
  return <LineChart title="Cumulative cost less actual's per policy" series={series} formatX={formatDayTime} formatY={usd} formatYAxis={usdScale} />;
}

/** Every choice but actual as a ranked bar, cheapest first, from the same differences the Totals table prints (Behaviour 6, 7). */
export function PolicyBarsChart({ replay }: { replay: ReplayResult }) {
  const actual = replay.policies.find((p) => p.id === 'actual');
  const bars = [...policyChoices(replay), ...settingChoices(replay)]
    .map((c) => ({ c, diff: difference(c, actual) }))
    .sort((a, b) => a.diff.cost.point - b.diff.cost.point)
    .map(({ c, diff }): RankedBar => {
      const [low, high] = differenceEnds(diff);
      const tip = differenceTip(c.label, c, actual, diff);
      return {
        key: c.id,
        name: c.label,
        note: c.isPing ? 'needs pings, which cachewise does not send' : null,
        isOutline: c.isPing,
        text: shortDifference(diff),
        value: diff.cost.point,
        low,
        high,
        rangeText: differenceSentence(diff),
        tip,
        rangeTip: `the range of the difference, from the low ends of the two totals to their high ends\n${tip}`,
      };
    });
  // The sentence of Behaviour 47 opens the caption when the verdict panel did not already say what a ping is.
  const caption = `${isPingExplained(replay) ? '' : `${PING_EXPLAINED} `}${PING_POLICIES}`;
  return <PolicyBars title="Difference from what you did, by policy" bars={bars} caption={caption} />;
}

function curveInputs(m: MedianPrefix): string {
  return `median prefix ${m.tokens} tokens (${m.model})\n${PREFIX_TIP}\n${priceTip(m.model, m.price)}`;
}

const kindOf = (b: Break): DotKind => (b.busy ? 'busy' : b.isColdReturn ? 'cold' : 'warm');

const KIND_WORDS: Record<DotKind, string> = { warm: 'warm return', cold: 'cold return', busy: 'busy break' };

const lengthOf = (ms: number): string => (ms < MINUTE ? `${Math.round(ms / 1000)} s` : formatDuration(ms));

/** Every break as a dot of the shared axis: its length, when it ended, its session, whether it was busy, and whether it came back cold with the tokens re-read (Behaviour 19). */
function axisDots(breaks: Break[]): AxisDot[] {
  return breaks.map((b, i) => {
    const length = lengthOf(b.durationMs);
    return {
      key: `break-${i}`,
      minutes: b.durationMs / MINUTE,
      kind: kindOf(b),
      name: `${length} break, ${KIND_WORDS[kindOf(b)]}`,
      tip: [
        `${length} break in ${b.session}`,
        `ended ${formatTime(b.end)}`,
        b.busy ? 'busy: a background task was running during it' : 'not busy',
        b.isColdReturn ? `came back to a cold cache: ${formatTokens(b.tokens)} re-read from scratch` : 'did not come back to a cold cache',
      ].join('\n'),
    };
  });
}

const busyColdCount = (breaks: Break[]): number => breaks.filter((b) => b.busy && b.isColdReturn).length;

/** How often the history outlasted the cache: one dot per break on the shared axis, with rules at 5 minutes and 1 hour (Behaviour 17 to 19). */
export function OutlastChart({ breaks }: { breaks: Break[] }) {
  return <BreakDots title="Breaks by length" dots={axisDots(breaks)} busyCold={busyColdCount(breaks)} />;
}

/** Each zone worded for the strip and for the list under it: the same text and the same working. */
function zoneRows(charts: Charts, median: MedianPrefix): (ZoneBar & { cost: string })[] {
  const { price, tokens } = median;
  const base = perMillion(price.inputPerM);
  const ping = tokenTotal(pingTokens(tokens));
  const read = `a read of ${tokens} x ${base} x ${price.readMult}`;
  const workings: Record<ZoneAction, (z: Zone) => string> = {
    nothing: () => `still warm on the 5-minute window: ${read}`,
    cold: () => `expired on the 5-minute window: a write of ${tokens} x ${base} x ${price.write5mMult}`,
    oneHour: () => `still warm on the 1-hour window: ${read}`,
    pings: (z) => `${z.pings[0] === z.pings[1] ? z.pings[0] : `${z.pings[0]} to ${z.pings[1]}`} pings at ${costStatement(ping, pointMoney(charts.pingCost), { form: 'short' })} each (a read of ${tokens} plus 10 output tokens), then ${read}`,
  };
  return charts.zones.map((z, i) => {
    const text = `${i + 1}. ${ZONE_NAMES[z.action]}, ${zoneRange(z)}`;
    const sent = (pings: number): number => (z.action === 'pings' ? pings : 0);
    const at = (cost: number, pings: number): string => costStatement(tokens + sent(pings) * ping, pointMoney(cost), { form: 'short' });
    const cost = z.costs[0] === z.costs[1] ? at(z.costs[0], z.pings[0]) : `${at(z.costs[0], z.pings[0])} to ${at(z.costs[1], z.pings[1])}`;
    return {
      key: `zone-${i}`,
      action: z.action,
      number: i + 1,
      name: ZONE_SHORT[z.action],
      fromMin: z.fromMin,
      toMin: z.toMin,
      text,
      cost,
      tip: `${text}: ${cost}\n${workings[z.action](z)}\n${curveInputs(median)}`,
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
          {z.text.replace(/^\d+\. /, '')}: <Tip tip={z.tip}>{z.cost}</Tip>
        </li>
      ))}
    </ol>
  );
}

export function NextPingChart({ charts, median }: { charts: Charts; median: MedianPrefix }) {
  const series: ChartSeries[] = [
    {
      id: 'value',
      label: 'P x penalty - ping cost',
      points: charts.nextPing.map((p) => {
        const value = `median prefix ${formatCompactTokens(median.tokens)}, value ${usd(p.value)}`;
        return {
          x: p.minutes,
          y: p.value,
          value,
          tip: `${formatMinutes(p.minutes)} away: ${value}\nP ${(p.probability * 100).toFixed(1)}% that the away gap ends within 5 more minutes, from ${charts.nonBusyCount} non-busy away gaps\npenalty ${costStatement(median.tokens, pointMoney(charts.penalty), { form: 'short' })} = (5-minute write multiplier - read multiplier) x ${median.tokens} x ${perMillion(median.price.inputPerM)}\nping cost ${costStatement(tokenTotal(pingTokens(median.tokens)), pointMoney(charts.pingCost), { form: 'short' })}\n${curveInputs(median)}`,
        };
      }),
    },
  ];
  return <LineChart title="Value of the next ping against time away" series={series} formatX={formatMinutes} formatY={usd} formatYAxis={usdScale} zeroLine />;
}
