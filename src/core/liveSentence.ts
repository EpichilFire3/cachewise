// Pure: what a Live card says to do, from the card and the clock of whoever draws it (spec Behaviour 1 to 11).
import { MIN_HISTORY, MINUTE } from './keepWarm';
import { inputTotal, isColdAt, type LiveCard } from './live';
import { costStatement, formatDayTime, formatHourMinute } from './wording';

/** A sentence around its one figure; the three pieces joined as they are make the exact sentence. */
export interface Pieces {
  before: string;
  figure: string;
  after: string;
}

/** A window that ended this long ago or longer is named by its day and time, as "cold since" is. */
const DAY_FORM_AFTER_MS = 12 * 60 * MINUTE;

/** The time a sentence names: hours and minutes rounded down, with the day when it is far behind the clock. */
const sentenceTime = (ts: number, now: number): string => (now - ts >= DAY_FORM_AFTER_MS ? formatDayTime(ts) : formatHourMinute(ts));

/** The cost the lead names: every input token of the last request at the write price of its window, or its tokens alone with no price. */
const leadCost = (card: LiveCard): string => costStatement(inputTotal(card.lastTokens), card.wake?.cold ?? null, { form: 'full', decimals: 2 });

/** The card's first sentence, chosen by its state at `now`. */
export function leadSentence(card: LiveCard, now: number): Pieces {
  if (isColdAt(card, now)) {
    const next = card.awaitsPrompt ? 'The next message' : "Claude's next request";
    return { before: `Went cold at ${sentenceTime(card.expiresAt, now)}. ${next} reads `, figure: leadCost(card), after: ' from scratch.' };
  }
  if (card.state === 'working') return { before: 'Claude is working. Nothing to do: each request it sends keeps the cache warm.', figure: '', after: '' };
  return { before: `Reply by ${sentenceTime(card.expiresAt, now)} to stay warm. After that the next message reads `, figure: leadCost(card), after: ' from scratch.' };
}

/** What follows the lead of a waiting, warm, priced card: what the person's own breaks say, or that the advice is from prices alone. Its figure is the one the working explains. */
export interface HistoryLine extends Pieces {
  kind: 'sentence' | 'caption';
  /** The working of the line's figure. */
  tip: string;
}

const BREAKS_LASTED_AFTER = ' of your breaks that lasted this long ended before the cache would go cold.';

export function historyLine(card: LiveCard, now: number): HistoryLine | null {
  const { recommendation: r, wake } = card;
  if (!r || !wake || card.state !== 'waiting' || isColdAt(card, now)) return null;
  if (r.counted < MIN_HISTORY) {
    return {
      kind: 'caption',
      before: 'from prices, not yet from your history (',
      figure: `${r.counted}`,
      after: ` of ${MIN_HISTORY} breaks seen)`,
      tip: [
        "a break is the time from a reply that ended Claude's turn to your next prompt",
        'breaks with a background task running are not counted',
        `what your breaks say is shown from ${MIN_HISTORY} counted breaks`,
      ].join('\n'),
    };
  }
  const percent = Math.round(r.probability * 100);
  const lead = 'Going by your history, it is';
  const pieces: Pieces =
    r.outlasted === 0
      ? { before: `${lead} fine to let it cool: none of your `, figure: `${r.counted}`, after: ' breaks lasted this long.' }
      : r.worthReturning
        ? { before: `${lead} worth returning: `, figure: `${percent}%`, after: BREAKS_LASTED_AFTER }
        : { before: `${lead} fine to let it cool: only `, figure: `${percent}%`, after: BREAKS_LASTED_AFTER };
  const { price } = wake;
  const writeMult = card.window === '5m' ? price.write5mMult : price.write1hMult;
  return {
    kind: 'sentence',
    ...pieces,
    tip: [
      `${r.counted} counted breaks, ${r.outlasted} of them lasted longer than the time away so far`,
      `chance of a return before the cache goes cold: ${(r.probability * 100).toFixed(0)}%`,
      `threshold ${(r.threshold * 100).toFixed(1)}% = read multiplier ${price.readMult} / (write multiplier ${writeMult} - read multiplier ${price.readMult})`,
    ].join('\n'),
  };
}
