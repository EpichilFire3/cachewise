import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory } from '../core/replay';
import type { SessionView } from '../core/sessions';
import type { ReplayResponse } from '../server/app';
import { HowItWorks } from '../ui/screens/HowItWorks';
import { assistant, T0, type Usage } from './jsonl';
import { textOf } from './liveFixtures';
import { PRICES, req, session } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { attrOf, buttonsIn, readRepoFile } from './theme';

// Spec Behaviour 22 (the screen names the median prefix's size, model and window), 23 (one slider from
// 0 to twice the window, starting at 0, the time away as text), 28 (nothing plays by itself), 29 (the
// slider and play button by keyboard) and Failure 40 (the example, and the no-logs message). The screen
// is rendered over a seeded replay response with no browser, so it is read as it first stands.

afterEach(() => {
  vi.useRealTimers();
});

function screen(sessions: SessionView[], found = true): string {
  const response: ReplayResponse = { logDir: '/logs/checked-here', found, replay: replayHistory(sessions, PRICES), hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } } };
  return renderSeeded([[['replay'], response]], createElement(HowItWorks), NOW);
}

/** One priced request of 84,321 tokens, a size the example does not have. */
function priced(usage: Usage = { write5m: 84_321 }): string {
  return screen([session([req('msg_1', T0, usage)])]);
}

/** The same request from a model the price file does not hold. */
function unpriced(): string {
  return screen([session([assistant({ id: 'msg_1', at: T0, usage: { write5m: 84_321 } })])]);
}

function noLogs(): string {
  return screen([], false);
}

/** The opening tags of the sliders. */
function sliders(markup: string): string[] {
  return [...markup.matchAll(/<input\b[^>]*>/g)].map((m) => m[0]).filter((tag) => attrOf(tag, 'type') === 'range');
}

function buttonTexts(markup: string): string[] {
  return buttonsIn(markup).map((button) => textOf(button.inner).trim());
}

describe('How it works on a priced history', () => {
  const names: { what: string; text: RegExp }[] = [
    { what: 'prefix size', text: /84,321/ },
    { what: 'model', text: /model-r/ },
    { what: 'window', text: /\b5[- ]?m(in(ute)?s?)?\b/ },
  ];

  it.each(names)('names the $what', ({ text }) => {
    expect(textOf(priced())).toMatch(text);
  });

  const ranges: { window: string; usage: Usage; max: string }[] = [
    { window: '5-minute', usage: { write5m: 84_321 }, max: '10' },
    { window: '1-hour', usage: { write1h: 84_321 }, max: '120' },
  ];

  it.each(ranges)('runs the slider from 0 to $max minutes on the $window window, starting at 0', ({ usage, max }) => {
    expect(sliders(priced(usage)).map((tag) => ({ min: attrOf(tag, 'min') ?? '0', max: attrOf(tag, 'max'), value: attrOf(tag, 'value') }))).toEqual([{ min: '0', max, value: '0' }]);
  });

  // How the time is written is not stated (ambiguous row): a zero with a time unit is asked for.
  it('shows the time away as text, at 0', () => {
    const text = textOf(priced());

    expect({ named: text.includes('time away'), zero: /(^|[^\d,.])0(:00| ?(s|m|h))/.test(text) }).toEqual({ named: true, zero: true });
  });

  it('draws the slider and play button as native controls', () => {
    const markup = priced();

    expect({ sliders: sliders(markup).length, play: buttonTexts(markup).filter((text) => text.includes('play')).length }).toEqual({ sliders: 1, play: 1 });
  });

  it('offers a play button and no Pause at first', () => {
    expect(buttonTexts(priced()).filter((text) => text.includes('pause'))).toEqual([]);
  });
});

describe('How it works with nothing priced', () => {
  const rows: { what: string; markup: () => string }[] = [
    { what: 'no priced request', markup: unpriced },
    { what: 'no logs', markup: noLogs },
  ];

  it.each(rows)('shows the example numbers given $what', ({ markup }) => {
    const text = textOf(markup());

    expect(['100,000', '$0.05', '$1.00'].filter((shown) => !text.includes(shown))).toEqual([]);
  });

  it.each(rows)('says they are examples given $what', ({ markup }) => {
    const examples = (text: string): number => text.split('example').length - 1;

    expect(examples(textOf(markup()))).toBeGreaterThan(examples(textOf(priced())));
  });

  it('shows the no-logs message with the folder checked given no logs', () => {
    const text = textOf(noLogs());

    expect({ message: text.includes('no logs were found'), folder: text.includes('/logs/checked-here') }).toEqual({ message: true, folder: true });
  });

  it('shows no no-logs message given logs with no priced request', () => {
    expect(textOf(unpriced())).not.toContain('no logs were found');
  });
});

// The technical constraint rules out a chart, diagram or animation library. The base manifest's list is
// not in the bundle, so this is a denylist (partial row in the ledger), as in visualPolish.test.ts.
const DRAWING_PACKAGES =
  /^(d3|d3-.*|@visx\/.*|recharts|victory|victory-.*|chart\.js|react-chartjs-2|echarts|echarts-.*|plotly.*|react-plotly.*|highcharts.*|@nivo\/.*|uplot|apexcharts|mermaid|reactflow|@xyflow\/.*|framer-motion|motion|gsap|animejs|lottie-.*|@lottiefiles\/.*|react-spring|@react-spring\/.*|popmotion|velocity-animate)$/;

describe('package manifest', () => {
  it('holds no chart, diagram or animation library', () => {
    const manifest = JSON.parse(readRepoFile('../../package.json')) as { dependencies: Record<string, string> };

    expect(Object.keys(manifest.dependencies).filter((name) => DRAWING_PACKAGES.test(name))).toEqual([]);
  });
});
