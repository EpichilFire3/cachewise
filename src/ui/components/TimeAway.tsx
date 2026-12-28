import { useState, type ReactNode } from 'react';
import { coldTimes, EXAMPLE, maxAway, prefixCost, warmthAfter, type HowItWorks } from '../../core/howItWorks';
import { MINUTE, staysWarm, WINDOW_MS } from '../../core/keepWarm';
import { formatDuration } from '../../core/wording';
import type { ReplayResponse } from '../../server/app';
import { usePlayback } from '../lib/usePlayback';
import { CostGraph } from './CostGraph';
import { PrefixBlocks } from './PrefixBlocks';
import { Count, Statement } from './Figure';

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
  const { times } = coldTimes(how);

  return (
    <>
      <section className="panel">
        <h2>{TIME_AWAY_HEADING}</h2>
        <p>
          {isExample ? 'Example numbers, not yours: ' : 'Your typical conversation: '}
          <Count n={how.tokens} /> on {how.model}, kept for {formatDuration(WINDOW_MS[how.window])}.
        </p>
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
        <div role="status" className="announce">
          <p>
            After {away} away your next message finds the cache {isRead ? 'warm and reuses the conversation' : 'cold and reads the conversation from scratch'}: <Statement tokens={how.tokens} cost={cost} />
            {!isRead && <>, {times}x the price of coming back in time</>}.
          </p>
        </div>
      </section>
      <section className="panel">
        <h2>The conversation, warm and cold</h2>
        <PrefixBlocks tokens={how.tokens} isRead={isRead} warmth={warmthAfter(how.window, minutes)} cost={cost} coldCost={prefixCost(how, Infinity)} />
      </section>
      <section className="panel">
        <h2>Cost of the next message</h2>
        <CostGraph windowMinutes={WINDOW_MS[how.window] / MINUTE} read={prefixCost(how, 0)} write={prefixCost(how, Infinity)} awayMinutes={minutes} tokens={how.tokens} />
      </section>
      {children?.({ how, minutes })}
    </>
  );
}
