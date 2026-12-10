import { WINDOW_MS } from '../../core/keepWarm';
import type { LineId, ReplayResult } from '../../core/replay';
import type { Charts, MedianPrefix } from '../../core/replayCharts';
import { Histogram } from '../components/Histogram';
import { LineChart, type ChartSeries } from '../components/LineChart';
import { formatDuration, priceTip, usd } from '../lib/format';

const LINE_LABELS: Record<LineId, string> = {
  actual: 'Actual',
  all5m: 'All 5-minute',
  all1h: 'All 1-hour',
  fixedPings: 'Fixed 4.5-minute pings',
  smartKeepWarm: 'Smart keep-warm',
  noCaching: 'No caching (reference)',
};

const LINE_ORDER = Object.keys(LINE_LABELS) as LineId[];
const formatMinutes = (m: number): string => formatDuration(m * 60_000);
const formatDay = (ts: number): string => new Date(ts).toLocaleDateString();

export function CumulativeChart({ replay }: { replay: ReplayResult }) {
  const series: ChartSeries[] = LINE_ORDER.map((id) => ({
    id,
    label: LINE_LABELS[id],
    points: replay.cumulative.map((p) => ({
      x: p.ts,
      y: p.costs[id],
      tip: `${LINE_LABELS[id]}: ${usd(p.costs[id])} cumulative by ${new Date(p.ts).toLocaleString()}\nthe sum of its priced requests${id === 'noCaching' ? ' with every prompt token as uncached input' : ' and pings, re-priced under the policy'}, up to this time; token totals and prices are in the totals hover`,
    })),
  }));
  return <LineChart title="Cumulative cost per policy" series={series} formatX={formatDay} formatY={usd} />;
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
  const base = `$${price.inputPerM}/M`;
  const point = (m: number, y: number, what: string) => ({ x: m, y, tip: `gap of ${formatMinutes(m)}: ${usd(y)}\n${what}\n${curveInputs(median)}` });
  const read = `a read of ${tokens} x ${base} x ${price.readMult}`;
  const kept = (m: number, window: '5m' | '1h') => m * 60_000 <= WINDOW_MS[window];
  const series: ChartSeries[] = [
    {
      id: 'fiveMinute',
      label: 'Let it go cold, 5-minute window',
      points: charts.breakEven.map((p) =>
        point(p.minutes, p.fiveMinute, kept(p.minutes, '5m') ? `still warm: ${read}` : `expired: a write of ${tokens} x ${base} x ${price.write5mMult}`),
      ),
    },
    {
      id: 'oneHour',
      label: 'Let it go cold, 1-hour window',
      points: charts.breakEven.map((p) =>
        point(p.minutes, p.oneHour, kept(p.minutes, '1h') ? `still warm: ${read}` : `expired: a write of ${tokens} x ${base} x ${price.write1hMult}`),
      ),
    },
    {
      id: 'fixedPings',
      label: 'Fixed 4.5-minute pings',
      points: charts.breakEven.map((p) =>
        point(p.minutes, p.fixedPings, `${p.pings} pings at ${usd(charts.pingCost)} each (a read of ${tokens} plus 10 output tokens), then ${read}`),
      ),
    },
  ];
  const marks = charts.awayMarks.map((m) => ({ x: m, tip: `one of your non-busy away gaps: ${formatMinutes(m)}` }));
  return <LineChart title="Cost of one gap against its length" series={series} formatX={formatMinutes} formatY={usd} marks={marks} />;
}

export function NextPingChart({ charts, median }: { charts: Charts; median: MedianPrefix }) {
  const series: ChartSeries[] = [
    {
      id: 'value',
      label: 'P x penalty - ping cost',
      points: charts.nextPing.map((p) => ({
        x: p.minutes,
        y: p.value,
        tip: `${formatMinutes(p.minutes)} away: ${usd(p.value)}\nP ${(p.probability * 100).toFixed(1)}% that the away gap ends within 5 more minutes, from ${charts.nonBusyCount} non-busy away gaps\npenalty ${usd(charts.penalty)} = (5-minute write multiplier - read multiplier) x ${median.tokens} x $${median.price.inputPerM}/M\nping cost ${usd(charts.pingCost)}\n${curveInputs(median)}`,
      })),
    },
  ];
  return <LineChart title="Value of the next ping against time away" series={series} formatX={formatMinutes} formatY={usd} zeroLine />;
}
