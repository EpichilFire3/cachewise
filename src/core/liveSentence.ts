// Pure: what a Live card says to do, from the card and the clock of whoever draws it (spec Behaviour 36).
import { MINUTE } from './keepWarm';
import { inputTotal, isColdAt, type LiveCard } from './live';
import type { Money } from './pricing';
import { formatDayTime, formatHourMinute } from './wording';

/** A sentence around its one figure. */
interface Pieces<Figure> {
  before: string;
  figure: Figure;
  after: string;
}

/** The tokens and cost a lead names; `cost` null: the model has no price. */
export interface Amount {
  tokens: number;
  cost: Money | null;
  /** The sentence names a day, which leaves no room for the longer "no price" form within its 14 words. */
  brief?: boolean;
}

/** A window that ended this long ago or longer is named by its day and time, as "cold since" is. */
const DAY_FORM_AFTER_MS = 12 * 60 * MINUTE;

const isDayForm = (ts: number, now: number): boolean => now - ts >= DAY_FORM_AFTER_MS;

/** The time a sentence names: hours and minutes rounded down, with the day when it is far behind the clock. */
const sentenceTime = (ts: number, now: number): string => (isDayForm(ts, now) ? formatDayTime(ts) : formatHourMinute(ts));

/** The cost the lead names: every input token of the last request at the write price of its window, or its tokens alone with no price. */
const leadCost = (card: LiveCard): Amount => ({ tokens: inputTotal(card.lastTokens), cost: card.wake?.cold ?? null });

/** The card's one sentence, chosen by its state at `now`. */
export function leadSentence(card: LiveCard, now: number): Pieces<Amount | null> {
  if (isColdAt(card, now)) {
    const figure = { ...leadCost(card), brief: isDayForm(card.expiresAt, now) };
    return { before: `Cold since ${sentenceTime(card.expiresAt, now)}. The next message re-reads `, figure, after: '.' };
  }
  if (card.state === 'working') return { before: 'Claude is working. Nothing to do.', figure: null, after: '' };
  return { before: `Warm until ${sentenceTime(card.expiresAt, now)}. A late reply re-reads `, figure: leadCost(card), after: '.' };
}
