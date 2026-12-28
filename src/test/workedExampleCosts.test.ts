import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PriceFile } from '../core/pricing';
import type { ReplayResponse } from '../server/app';
import { Home } from '../ui/screens/Home';
import { beyondFigure } from './chartTipsRig';
import { elementsNamed, shapeIn, shapeOf } from './controlRig';
import { noLogsReplay, replayOf, sectionMarkup, WARM_OR_COLD, weekOfHome } from './homeRig';
import { PREFIX, PRICE, REPLAY_MODEL } from './replayFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { said, tips } from './statementText';
import { attrOf, buttonsIn, classesIn } from './theme';

// Spec ui-declutter-and-cache-actions Behaviour 30, Home's "Warm or cold" panel: the worked example as two columns of
// one token count. The typical conversation is 100,000 tokens. At $1 per million on the 1-hour window, its price not
// verified, it is read for 0.01 and written for 0.20, 20 times as much; at $8 on the 5-minute window (homeRig.ts) for
// 0.08 and 1.00, 12.5 times. The example shown with no logs reads for $0.05 and writes for $1.00, 20 times. Text is
// lower case (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const UNVERIFIED: PriceFile = { [REPLAY_MODEL]: { ...PRICE, verified: false } };

/** One request that wrote the conversation to the 1-hour cache. */
const oneWrite = (): ReplayResponse => replayOf({ write1h: PREFIX }, UNVERIFIED);

function homeOver(replay: ReplayResponse): string {
  const data: [QueryKey, unknown][] = [
    [['live'], liveResponse([])],
    [['replay'], replay],
    [['week'], weekOfHome({}, replay.found)],
  ];
  return renderSeeded(data, createElement(Home, {}), NOW);
}

const panelOf = (replay: ReplayResponse): string => sectionMarkup(homeOver(replay), WARM_OR_COLD);

/** The text of the left column and of the right one, each from its own title on. */
function columnsOf(replay: ReplayResponse): { left: string; right: string } {
  const text = said(panelOf(replay));
  const [left, right] = [text.indexOf('back in time'), text.indexOf('back late')];
  if (left < 0 || right < left) throw new Error('the panel does not show "Back in time" and then "Back late"');
  return { left: text.slice(left, right), right: text.slice(right) };
}

describe('Warm or cold', () => {
  const rows: { what: string; replay: () => ReplayResponse; read: string; written: string; times: string }[] = [
    { what: 'a 1-hour history', replay: oneWrite, read: '~$0.01', written: '~$0.20', times: '(20x)' },
    { what: 'a 5-minute history', replay: () => replayOf(), read: '~$0.08', written: '~$1.00', times: '(12.5x)' },
    { what: 'no logs', replay: noLogsReplay, read: '~$0.05', written: '~$1.00', times: '(20x)' },
  ];

  it.each(rows)('states $read in time and $written $times late over $what, for the same tokens', ({ replay, read, written, times }) => {
    const { left, right } = columnsOf(replay());

    expect({
      left: [/\bwarm\b/.test(left), left.includes('reuses 100k tokens'), left.includes(read)],
      right: [/\bcold\b/.test(right), right.includes('re-reads 100k tokens'), right.includes(written), right.includes(times)],
    }).toEqual({ left: [true, true, true], right: [true, true, true, true] });
  });

  it('draws the Warm icon and then the Cold one', () => {
    const states = [shapeOf('flame'), shapeOf('snowflake')];
    const drawn = elementsNamed(panelOf(oneWrite()), ['svg']).map(({ whole }) => shapeIn(whole));

    expect([...new Set(drawn.filter((shape) => states.includes(shape)))]).toEqual(states);
  });

  it('names the model of the typical conversation in its caption', () => {
    expect(said(panelOf(oneWrite()))).toContain('for your typical conversation on model-r.');
  });

  // Behaviour 6: a tooltip holds the exact count or the range, and no price or multiplier.
  it('says the exact tokens and nothing beyond the figure in a tooltip', () => {
    const texts = tips(panelOf(oneWrite())).filter((tip) => tip !== '');

    expect({ exact: texts.some((tip) => tip.startsWith('100,000 tokens.')), beyond: beyondFigure(texts) }).toEqual({ exact: true, beyond: [] });
  });

  // "Home has no slider, no Play button and no chart."
  it('leaves no range input, no Play button and no chart on Home', () => {
    const markup = homeOver(oneWrite());

    expect({
      panel: said(markup).includes(WARM_OR_COLD),
      ranges: [...markup.matchAll(/<input\b[^>]*>/g)].filter((m) => attrOf(m[0], 'type') === 'range').length,
      play: buttonsIn(markup).filter(({ tag, inner }) => /\bplay\b/i.test(`${said(inner)} ${attrOf(tag, 'aria-label') ?? ''}`)).length,
      charts: classesIn(markup).includes('chart') || /\sdata-tip=/.test(markup),
    }).toEqual({ panel: true, ranges: 0, play: 0, charts: false });
  });
});
