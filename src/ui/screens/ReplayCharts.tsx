import type { ComponentProps } from 'react';
import { pingTokens } from '../../core/keepWarm';
import type { Money } from '../../core/pricing';
import { POLICY_LABELS, type ReplayResult } from '../../core/replay';
import type { Charts, MedianPrefix } from '../../core/replayCharts';
import { tokenTotal } from '../../core/sessions';
import { policyChoices, settingChoices } from '../../core/verdict';
import { Histogram } from '../components/Histogram';
import { LineChart } from '../components/LineChart';
import { PolicyBars, type RankedBar } from '../components/PolicyBars';
import { costTip, differenceTip, formatMinutes, priceTip } from '../lib/format';
import { costStatement, difference, differenceEnds, differenceSentence, formatCompactTokens, formatDayTime, formatTime, perMillion, shortDifference, usd, usdScale } from '../../core/wording';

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
  return <PolicyBars title="Difference from what you did, by policy" bars={bars} />;
}

export function HistogramChart({ charts }: { charts: Charts }) {
  const bars = charts.histogram.map((b) => {
    const range = b.toMin === null ? `${b.fromMin} min or more` : `${b.fromMin} to ${b.toMin} min`;
    return {
      label: b.toMin === null ? `${b.fromMin}+` : `${b.fromMin}-${b.toMin}`,
      nonBusy: { value: b.nonBusy, tip: `${b.nonBusy} non-busy away gaps lasting ${range}, from the end-of-turn request to the human prompt` },
      busy: { value: b.busy, tip: `${b.busy} busy away gaps lasting ${range}, with a background task running during them` },
    };
  });
  return <Histogram title="Away gaps by length in minutes" bars={bars} />;
}

function curveInputs(m: MedianPrefix): string {
  return `median prefix ${m.tokens} tokens (${m.model})\n${priceTip(m.model, m.price)}`;
}

export function BreakEvenChart({ charts, median }: { charts: Charts; median: MedianPrefix }) {
  const { price, tokens } = median;
  const base = perMillion(price.inputPerM);
  const ping = tokenTotal(pingTokens(tokens));
  const point = (m: number, y: number, priced: number, what: string) => {
    const value = costStatement(priced, pointMoney(y), { form: 'short' });
    return { x: m, y, value, tip: `gap of ${formatMinutes(m)}: ${value}\n${what}\n${curveInputs(median)}` };
  };
  const read = `a read of ${tokens} x ${base} x ${price.readMult}`;
  const series: ChartSeries[] = [
    {
      id: 'fiveMinute',
      label: 'Let it go cold, 5-minute window',
      points: charts.breakEven.map((p) =>
        point(p.minutes, p.fiveMinute, tokens, p.warm5m ? `still warm: ${read}` : `expired: a write of ${tokens} x ${base} x ${price.write5mMult}`),
      ),
    },
    {
      id: 'oneHour',
      label: 'Let it go cold, 1-hour window',
      points: charts.breakEven.map((p) =>
        point(p.minutes, p.oneHour, tokens, p.warm1h ? `still warm: ${read}` : `expired: a write of ${tokens} x ${base} x ${price.write1hMult}`),
      ),
    },
    {
      id: 'fixedPings',
      label: POLICY_LABELS.fixedPings,
      points: charts.breakEven.map((p) =>
        point(p.minutes, p.fixedPings, tokens + p.pings * ping, `${p.pings} pings at ${costStatement(ping, pointMoney(charts.pingCost), { form: 'short' })} each (a read of ${tokens} plus 10 output tokens), then ${read}`),
      ),
    },
  ];
  const marks = charts.awayMarks.map((m) => ({ x: m, tip: `one of your non-busy away gaps: ${formatMinutes(m)}` }));
  return <LineChart title="Cost of one gap against its length" series={series} formatX={formatMinutes} formatY={usd} formatYAxis={usdScale} marks={marks} />;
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
