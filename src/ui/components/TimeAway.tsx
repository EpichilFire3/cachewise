import { useState, type ReactNode } from 'react';
import { coldTimes, EXAMPLE, maxAway, prefixCost, warmthAfter, type HowItWorks } from '../../core/howItWorks';
import { MINUTE, staysWarm, WINDOW_MS } from '../../core/keepWarm';
import { costStatement, formatDuration, WINDOW_LENGTHS } from '../../core/wording';
import type { ReplayResponse } from '../../server/app';
import { formatTokens, PREFIX_TIP, prefixCostTip, priceTip } from '../lib/format';
import { WINDOWS } from '../lib/rewriteTable';
import { usePlayback } from '../lib/usePlayback';
import { CostGraph } from './CostGraph';
import { PrefixBlocks } from './PrefixBlocks';
import { Sentence } from './Sentence';
import { Tip } from './Tip';

export const TIME_AWAY_HEADING = 'Drag to see what a break costs';

/** What the screen draws from: the median request of the loaded history, or the example when no request has a price. */
interface Numbers {
  how: HowItWorks;
  minutes: number;
}

/** Whether the screen draws from the example: no request of the loaded history has a price. Home and the Guide both ask, so they cannot disagree. */
export function isExampleReplay(replay: ReplayResponse): boolean {
  return !replay.found || !replay.replay.howItWorks;
}

/** The numbers the slider draws from. `children` draws what follows the slider and follows it, from the numbers shown and the minutes away. */
interface TimeAwayProps {
  replay: ReplayResponse;
  children?: (shown: Numbers) => ReactNode;
}

/** The time-away slider with its sentence, its two rows of blocks and its cost graph; Home and the Guide both show it, so they cannot disagree. */
export function TimeAway({ replay, children }: TimeAwayProps) {
  const isExample = isExampleReplay(replay);
  const how = (replay.found && replay.replay.howItWorks) || EXAMPLE;
  const [chosen, setMinutes] = useState(0);
  const max = maxAway(how.window);
  // New numbers can shorten the range (another window, or the example replaced); the slider stays on it.
  const minutes = Math.min(chosen, max);
  const playback = usePlayback(minutes, max, setMinutes);
  const isRead = staysWarm(minutes * MINUTE, how.window);
  const cost = prefixCost(how, minutes);
  const away = formatDuration(minutes * MINUTE);
  const prices = priceTip(how.model, how.price);
  const { write, read, times } = coldTimes(how);
  const timesTip = `${WINDOW_LENGTHS[how.window]} writes x${write} divided by reads x${read} = ${times}`;

  return (
    <>
      <section className="panel">
        <h2>{TIME_AWAY_HEADING}</h2>
        <Sentence>
          {isExample ? 'Example numbers, not yours: ' : 'Your typical conversation: '}
          <Tip tip={`${isExample ? 'made-up numbers: no request in the history has a price\n' : "the request at the median prefix of the loaded history, the one Replay's curves use\n"}${PREFIX_TIP}\n${prices}`}>{formatTokens(how.tokens)}</Tip> on {how.model}, kept for{' '}
          {WINDOWS[how.window]}.
        </Sentence>
        <div className="slider">
          <label htmlFor="time-away">Time away</label>
          <input
            id="time-away"
            type="range"
            min={0}
            max={max}
            step={1}
            value={minutes}
            aria-valuetext={away}
            onChange={(e) => {
              playback.pause();
              setMinutes(Number(e.target.value));
            }}
          />
          <output htmlFor="time-away">{away}</output>
          <button type="button" onClick={playback.toggle}>
            {playback.playing ? 'Pause' : 'Play'}
          </button>
        </div>
        {/* The live region holds the sentence and the list its workings print in after it, so a move of the slider announces both. */}
        <div role="status" className="announce">
          <Sentence>
            After {away} away your next message finds the cache {isRead ? 'warm and reuses the conversation' : 'cold and reads the conversation from scratch'}:{' '}
            <Tip tip={prefixCostTip(how.tokens, isRead, cost, prices)}>{costStatement(how.tokens, cost, { form: 'full', decimals: 2 })}</Tip>
            {!isRead && (
              <>
                , <Tip tip={timesTip}>{times} times the price of coming back in time</Tip>
              </>
            )}
            .
          </Sentence>
        </div>
      </section>
      <section className="panel">
        <h2>The conversation, warm and cold, at API prices</h2>
        <PrefixBlocks tokens={how.tokens} isRead={isRead} warmth={warmthAfter(how.window, minutes)} cost={cost} coldCost={prefixCost(how, Infinity)} inputs={prices} />
      </section>
      <section className="panel">
        <h2>Cost of the next message at API prices</h2>
        <CostGraph windowMinutes={WINDOW_MS[how.window] / MINUTE} read={prefixCost(how, 0)} write={prefixCost(how, Infinity)} awayMinutes={minutes} tokens={how.tokens} inputs={`${formatTokens(how.tokens)} of conversation\n${prices}`} />
      </section>
      {children?.({ how, minutes })}
    </>
  );
}
