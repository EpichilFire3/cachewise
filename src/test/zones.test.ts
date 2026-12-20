import { describe, expect, it } from 'vitest';
import { buildZones, type ZoneAction } from '../core/replayCharts';
import { chartsOf, nonBusyGaps } from './replayFixtures';

// Spec e4-replay-and-session-pages Behaviour 12: zones from "the lower envelope of the three costs": going cold on the
// 5-minute window (a read up to 5 minutes, the 5-minute write past it), the 1-hour window (a read up to 60 minutes,
// the 1-hour write past it) and fixed pings (a read and a ping every 4.5 minutes: 13 of them up to 63 minutes, one
// more every 4.5 minutes after). "When costs are equal the earliest in that order wins": do nothing, let it go cold,
// be on the 1-hour window, pings. The zones at PRICE's prices are in replayCharts.test.ts.

interface Costs {
  read: number;
  written5m: number;
  written1h: number;
  ping: number;
}

const zonesOf = ({ read, written5m, written1h, ping }: Costs) => buildZones(read, written5m, written1h, ping);

const edges = (costs: Costs): [ZoneAction, number, number][] => zonesOf(costs).map((zone) => [zone.action, zone.fromMin, zone.toMin]);

describe('buildZones', () => {
  // 1 + 13 pings is 14 up to 63 minutes, 1 + 22 is 23 up to 4.5 x 23 = 103.5, and 1 + 23 is 24, dearer than 23.5.
  it('names pings from 1 hour to the exact length where going cold gets cheaper', () => {
    expect(edges({ read: 1, written5m: 23.5, written1h: 40, ping: 1 })).toEqual([
      ['nothing', 0, 5],
      ['oneHour', 5, 60],
      ['pings', 60, 103.5],
      ['cold', 103.5, 480],
    ]);
  });

  const ties: { tie: string; costs: Costs; zones: [ZoneAction, number, number][] }[] = [
    { tie: 'letting it go cold over the 1-hour window while it is warm', costs: { read: 1, written5m: 1, written1h: 2, ping: 1 }, zones: [['nothing', 0, 5], ['cold', 5, 480]] },
    { tie: 'letting it go cold over the 1-hour window past an hour', costs: { read: 1, written5m: 3, written1h: 3, ping: 10 }, zones: [['nothing', 0, 5], ['oneHour', 5, 60], ['cold', 60, 480]] },
    { tie: 'letting it go cold over 13 pings', costs: { read: 1, written5m: 14, written1h: 20, ping: 1 }, zones: [['nothing', 0, 5], ['oneHour', 5, 60], ['cold', 60, 480]] },
    { tie: 'the 1-hour window over pings that cost nothing', costs: { read: 1, written5m: 3, written1h: 4, ping: 0 }, zones: [['nothing', 0, 5], ['oneHour', 5, 60], ['pings', 60, 480]] },
  ];

  it.each(ties)('gives a tie to the earlier action: $tie', ({ costs, zones }) => {
    expect(edges(costs)).toEqual(zones);
  });

  it('is one zone from its lowest to its highest cost when the action stays and the cost changes', () => {
    const zones = zonesOf({ read: 1, written5m: 3, written1h: 2, ping: 10 });

    expect(zones.map(({ action, fromMin, toMin, costs }) => ({ action, fromMin, toMin, costs }))).toEqual([
      { action: 'nothing', fromMin: 0, toMin: 5, costs: [1, 1] },
      { action: 'oneHour', fromMin: 5, toMin: 480, costs: [1, 2] },
    ]);
  });

  // Past an hour the 5-minute write and the 1-hour write are what is left without pings.
  const without: { what: string; costs: Costs; cheapest: ZoneAction }[] = [
    { what: 'going cold', costs: { read: 1, written5m: 16, written1h: 20, ping: 1 }, cheapest: 'cold' },
    { what: 'the 1-hour window', costs: { read: 1, written5m: 20, written1h: 16, ping: 1 }, cheapest: 'oneHour' },
  ];

  it.each(without)('gives a ping zone the cheapest choice without pings: $what', ({ costs, cheapest }) => {
    expect(zonesOf(costs).filter((zone) => zone.action === 'pings').map((zone) => zone.without)).toEqual([[cheapest]]);
  });
});

// Technical constraints: "answer fields nothing reads after this change are removed, the histogram among them."
describe('the charts of the replay answer', () => {
  it('carries none of the removed fields', () => {
    const fields = Object.keys(chartsOf(nonBusyGaps()).charts);

    expect(fields.filter((field) => ['histogram', 'breakEven', 'awayMarks', 'awayBeyondRange'].includes(field))).toEqual([]);
  });
});
