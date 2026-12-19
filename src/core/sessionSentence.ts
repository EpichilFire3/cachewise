// Pure: the sentences a session's page opens with, as words and the figures that carry a working (Behaviour 25, 26, Failure 41).
import { addMoney, NO_MONEY } from './pricing';
import type { RewriteCause } from './rewrites';
import type { SessionView } from './sessions';
import { stripMarks, type StripMark } from './turnStrip';
import { causeName, formatDuration, formatMoney, formatTime, formatTokens } from './wording';

/** A piece of a sentence: plain words, or a figure with the working that shows where it comes from. */
type Segment = string | { figure: string; working: string };
export type Sentence = Segment[];

const times = (n: number): string => (n === 1 ? 'once' : `${n} times`);

/** A length as it reads before "break" or "wait": 7-minute, 4 h, 1 h 20 min. */
function lengthWords(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return `${Math.round(ms / 1000)}-second`;
  if (minutes < 60) return `${minutes}-minute`;
  return minutes % 60 === 0 ? `${minutes / 60} h` : formatDuration(ms);
}

/** What the expiry rewrite at `mark` came after: the break it ended, else the wait between it and the request before it. */
function afterOf({ breakGap, gapMs, prevTs, request }: StripMark): Segment[] {
  if (breakGap?.end != null) {
    const working = `from the end-of-turn request at ${formatTime(breakGap.start)} to the human prompt at ${formatTime(breakGap.end)}`;
    return ['after a ', { figure: lengthWords(breakGap.end - breakGap.start), working }, ' break'];
  }
  const working = prevTs === null ? 'the request gap' : `between the request at ${formatTime(prevTs)} and this one at ${formatTime(request.ts)}`;
  return ['after a ', { figure: lengthWords(gapMs ?? 0), working }, ' wait between requests'];
}

function coldSentence(marks: StripMark[]): Sentence {
  const cold = marks.filter((m) => m.request.rewrite?.cause === 'expiry');
  if (cold.length === 0) return ['This session never went cold after it started.'];
  const rewrites = cold.flatMap((m) => (m.request.rewrite ? [m.request.rewrite] : []));
  // The first of equals: a later one must have strictly more tokens to replace it.
  const worst = cold.reduce((best, m) => ((m.request.rewrite?.tokens ?? 0) > (best.request.rewrite?.tokens ?? 0) ? m : best));
  const tokens = rewrites.reduce((sum, r) => sum + r.tokens, 0);
  const pricedTokens = rewrites.reduce((sum, r) => (r.extra ? sum + r.tokens : sum), 0);
  const extra = rewrites.reduce((sum, r) => (r.extra ? addMoney(sum, r.extra) : sum), NO_MONEY);
  const count = { figure: times(cold.length), working: "requests of this session's own conversation whose rewrite cause is expiry" };
  const cost: Segment[] =
    pricedTokens === 0
      ? ['(no price for this model)']
      : [
          '(about ',
          { figure: formatMoney(extra), working: `${formatTokens(pricedTokens)} rewritten, priced at the cache write price less the cache read price, summed; rewrites with no price add nothing` },
          ' more at API prices)',
          ...(tokens > pricedTokens
            ? [', ', { figure: (tokens - pricedTokens).toLocaleString('en-US'), working: 'tokens of rewrites whose model has no price-file entry, left out of the dollars' }, ' of them with no price']
            : []),
        ];
  return [
    'This session went cold ',
    count,
    cold.length === 1 ? ', ' : ', most expensively ',
    ...afterOf(worst),
    ', and re-read ',
    { figure: formatTokens(tokens), working: `the tokens each expiry rewrite re-read, summed over ${cold.length}` },
    ' from scratch ',
    ...cost,
    '.',
  ];
}

/** The other rewrites of the conversation, counted per cause with the cause's plain name. */
function otherSentence(marks: StripMark[]): Sentence | null {
  const counts = new Map<RewriteCause, number>();
  for (const { request } of marks) {
    if (request.rewrite && request.rewrite.cause !== 'expiry') counts.set(request.rewrite.cause, (counts.get(request.rewrite.cause) ?? 0) + 1);
  }
  if (counts.size === 0) return null;
  const parts = [...counts].flatMap(([cause, n], i): Segment[] => [
    i > 0 ? ', ' : '',
    `${causeName(cause)} `,
    { figure: times(n), working: `requests of this session's own conversation whose rewrite cause is ${cause}` },
  ]);
  return ['Its other rewrites: ', ...parts, '.'];
}

function subagentSentence(session: Pick<SessionView, 'subagents'>): Sentence | null {
  const n = session.subagents.flatMap((run) => run.timelines.flatMap((t) => t.requests)).filter((r) => r.rewrite?.cause === 'expiry').length;
  if (n === 0) return null;
  return ['Its subagent runs went cold ', { figure: times(n), working: "requests of this session's subagent runs whose rewrite cause is expiry" }, '.'];
}

/** What the page says about the session's own conversation: when it went cold, its other rewrites and its subagent runs' cold starts. None for a session with no request. */
export function sessionSentences(session: Pick<SessionView, 'timelines' | 'awayGaps' | 'subagents'>): Sentence[] {
  const marks = stripMarks(session);
  if (marks.length === 0) return [];
  return [coldSentence(marks), otherSentence(marks), subagentSentence(session)].filter((s): s is Sentence => s !== null);
}
