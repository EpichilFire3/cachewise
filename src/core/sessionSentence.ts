// Pure: the sentences a session's page opens with, as words and the figures among them (Behaviour 25, 26, Failure 41).
import { totalRewrites } from './rewrites';
import type { SessionView } from './sessions';
import { stripMarks, type StripMark } from './turnStrip';
import type { Money } from './pricing';
import { causeName, formatDuration } from './wording';

/** A piece of a sentence: plain words, or a rounded figure, a token count or a cost. */
type Segment = string | { count: number } | { cost: Money };
export type Sentence = Segment[];

const times = (n: number): string => (n === 1 ? 'once' : `${n} times`);

/** What the expiry rewrite at `mark` came after: the break it ended, else the wait between it and the request before it. */
function afterOf({ breakGap, gapMs }: StripMark): string {
  if (breakGap?.end != null) return `after a ${formatDuration(breakGap.end - breakGap.start)} break`;
  return `after a ${formatDuration(gapMs ?? 0)} wait between requests`;
}

function coldSentence(marks: StripMark[]): Sentence {
  const { causes } = totalRewrites(
    marks.map((m) => m.request),
    [],
  );
  const total = causes.find((c) => c.cause === 'expiry');
  if (!total || total.count === 0) return ['This session never went cold after it started.'];
  const { count, tokens, pricedTokens, extra } = total;
  const cold = marks.filter((m) => m.request.rewrite?.cause === 'expiry');
  // The first of equals: a later one must have strictly more tokens to replace it.
  const worst = cold.reduce((best, m) => ((m.request.rewrite?.tokens ?? 0) > (best.request.rewrite?.tokens ?? 0) ? m : best));
  const cost: Segment[] =
    pricedTokens === 0
      ? ['(no price for this model)']
      : [
          '(',
          { cost: extra },
          ' more)',
          ...(tokens > pricedTokens ? [', ', { count: tokens - pricedTokens }, ' of them with no price'] : []),
        ];
  return [
    'This session went cold ',
    times(count),
    count === 1 ? ', ' : ', most expensively ',
    afterOf(worst),
    ', and re-read ',
    { count: tokens },
    ' from scratch ',
    ...cost,
    '.',
  ];
}

/** The other rewrites of the conversation, counted per cause with the cause's plain name. */
function otherSentence(marks: StripMark[]): Sentence | null {
  const others = totalRewrites(
    marks.map((m) => m.request),
    [],
  ).causes.filter((c) => c.cause !== 'expiry' && c.count > 0);
  if (others.length === 0) return null;
  const parts = others.flatMap(({ cause, count }, i): Segment[] => [i > 0 ? ', ' : '', `${causeName(cause)} `, times(count)]);
  return ['Its other rewrites: ', ...parts, '.'];
}

function subagentSentence(session: Pick<SessionView, 'subagents'>): Sentence | null {
  const n = session.subagents.flatMap((run) => run.timelines.flatMap((t) => t.requests)).filter((r) => r.rewrite?.cause === 'expiry').length;
  if (n === 0) return null;
  return ['Its subagent runs went cold ', times(n), '.'];
}

/** What the page says about the session's own conversation: when it went cold, its other rewrites and its subagent runs' cold starts. None for a session with no request. */
export function sessionSentences(session: Pick<SessionView, 'timelines' | 'awayGaps' | 'compactionCalls' | 'subagents'>): Sentence[] {
  const marks = stripMarks(session);
  if (marks.length === 0) return [];
  return [coldSentence(marks), otherSentence(marks), subagentSentence(session)].filter((s): s is Sentence => s !== null);
}
