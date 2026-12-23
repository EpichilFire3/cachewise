import { MIN_HISTORY } from '../../core/keepWarm';
import { NO_MONEY } from '../../core/pricing';
import type { ReplayResult } from '../../core/replay';
import { outlastCounts, type Break } from '../../core/breaks';
import type { Charts, MedianPrefix, ZoneAction } from '../../core/replayCharts';
import { buildUp, pingWorth, policyChoices, replayVerdict, settingChoices, TIE, type BuildUpSide, type Choice, type Verdict } from '../../core/verdict';
import { costTotal, countOf, difference, differenceSentence, formatTokens, totalStatement, unpricedTokens } from '../../core/wording';
import { Sentence } from '../components/Sentence';
import { Tip } from '../components/Tip';
import { useDisplayMode } from '../lib/displayMode';
import { costTip, differenceTip, formatEdge, formatMinutes, priceTip } from '../lib/format';
import { routeFragment } from '../lib/route';

const PING_NOTE = 'cachewise does not send pings';
export const PING_EXPLAINED = 'A ping is a tiny request sent while you are away, only to keep the cache from running out.';
const BREAKS_TIP = 'away gaps that have ended in the loaded history, busy ones included';
const TIE_PERCENT = `${TIE * 100}%`;

const joinNames = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

const actualOf = (replay: ReplayResult) => replay.policies.find((p) => p.id === 'actual');

/** The verdict of the named choices, or null when there is nothing priced to compare (Failure 38). */
const verdictOf = (replay: ReplayResult) => {
  const actual = actualOf(replay);
  if (!actual || replay.noCaching.inputs.priced === 0) return null;
  return replayVerdict([...policyChoices(replay), ...settingChoices(replay)], actual.total);
};

/** Whether the verdict panel says what a ping is: it does when every named choice sends pings (Behaviour 4, 47). */
export const isPingExplained = (replay: ReplayResult): boolean => (verdictOf(replay)?.windows ?? null) !== null;

/**
 * A Replay figure with its working, the working headed by the figure's plain form: in Accessible that heading prints after the
 * paragraph, a second mention, and a Replay panel says "at API prices" once (e2-tokens-first Behaviour 7, ticket #84). Tip's
 * `of` prints nothing in the figure's place in Accessible, so the figure is printed here.
 */
export function PlainTermTip({ tip, figure, plain }: { tip: string; figure: string; plain: string }) {
  const isAccessible = useDisplayMode() === 'accessible';
  return (
    <>
      <Tip tip={tip} of={plain}>
        {figure}
      </Tip>
      {isAccessible && figure}
    </>
  );
}

/** "Smart keep-warm: wrote ... than what you did", the difference with its working; `full` for a panel's first figure only (e2-tokens-first Behaviour 7). */
function Than({ choice, replay, form }: { choice: Choice; replay: ReplayResult; form?: 'full' | 'plain' }) {
  const actual = actualOf(replay);
  const diff = difference(choice, actual);
  return (
    <>
      <PlainTermTip tip={differenceTip(choice.label, choice, actual, diff)} figure={differenceSentence(diff, { form })} plain={differenceSentence(diff)} /> than what you did
    </>
  );
}

/** What a verdict rests on: "over your 12 breaks in 3 sessions", or "with no breaks yet in 3 sessions" (Behaviour 1, Failure 39, 40). */
function History({ counts }: { counts: ReplayResult['counts'] }) {
  const sessions = <Tip tip="sessions in the loaded history">{countOf(counts.sessions, 'session')}</Tip>;
  if (counts.breaks === 0) return <>with no breaks yet in {sessions}</>;
  return (
    <>
      over your <Tip tip={BREAKS_TIP}>{countOf(counts.breaks, 'break')}</Tip> in {sessions}
    </>
  );
}

/** The named choices and their case, as the verdict and the sentence above the bars both open, so the two cannot disagree (Behaviour 3). */
function Named({ verdict }: { verdict: Verdict }) {
  const names = joinNames(verdict.named.map((c) => c.label));
  if (verdict.kind === 'tie') return <>{names} tie as cheapest</>;
  return (
    <>
      {names} would have been {verdict.kind === 'cheapest' ? 'cheapest' : 'as cheap as any policy'}
    </>
  );
}

/** The first panel's sentences: the verdict, and when only ping policies are named, what cachewise would do instead (Behaviour 1 to 5, Failure 38). */
export function ReplayVerdict({ replay }: { replay: ReplayResult }) {
  const verdict = verdictOf(replay);
  if (!verdict) {
    return <Sentence>There is no priced request to compare yet. This fills in as Claude Code runs on a model that has a price.</Sentence>;
  }
  const { lead, windows } = verdict;
  const history = <History counts={replay.counts} />;
  return (
    <>
      <Sentence className="verdict">
        {lead === null ? (
          <>
            What you did was as cheap as any other policy {history}: none would have saved more than {TIE_PERCENT}.
          </>
        ) : (
          <>
            <Named verdict={verdict} /> {history}: <Than choice={lead} replay={replay} form="full" />.
          </>
        )}
      </Sentence>
      {windows !== null && (
        <>
          <Sentence>{PING_NOTE}; this is what they would have done.</Sentence>
          <Sentence>{PING_EXPLAINED}</Sentence>
          <Sentence>
            {windows.length === 0 ? (
              <>No cache window you can set would have saved more than {TIE_PERCENT}.</>
            ) : (
              <>
                Of the cache windows you can set, {joinNames(windows.map((c) => c.label))} {windows.length === 1 ? 'was' : 'were'} cheapest: <Than choice={windows[0] as Choice} replay={replay} />.
              </>
            )}
          </Sentence>
        </>
      )}
    </>
  );
}

/**
 * Opens "Which policy is cheapest?" with the verdict's answer. Its heading is a question, so this sentence is what says "at API
 * prices" for the panel, before the first bar's dollars (e2-tokens-first Behaviour 7, ticket #84).
 */
export function CheapestSentence({ replay }: { replay: ReplayResult }) {
  const verdict = verdictOf(replay);
  if (!verdict) return null;
  const { lead } = verdict;
  return (
    <Sentence>
      {lead === null ? (
        <>What you did was as cheap as any of these: none would have saved more than {TIE_PERCENT} at API prices.</>
      ) : (
        <>
          <Named verdict={verdict} />: <Than choice={lead} replay={replay} form="full" />.
        </>
      )}
    </Sentence>
  );
}

/** What the same requests would have cost with no caching, as a cost statement; no chart draws it (Behaviour 8). Plain, since the sentence above the bars already said "at API prices". */
export function NoCachingSentence({ replay }: { replay: ReplayResult }) {
  const { total, inputs } = replay.noCaching;
  const cost = costTotal(total, inputs);
  return (
    <Sentence>
      With no caching, the same requests would have cost{' '}
      <Tip tip={costTip('every prompt token (uncached input, reads and writes) priced as uncached input', inputs)}>{totalStatement(cost)}</Tip>
      {unpricedTokens(cost)}.
    </Sentence>
  );
}

/** One side of the build-up; `isFirst` when it is read first, so that its first difference is the panel's first figure. */
function Side({ side, word, replay, isFirst }: { side: BuildUpSide; word: string; replay: ReplayResult; isFirst: boolean }) {
  return (
    <>
      {side.named.map((c, i) => (
        <span key={c.id}>
          {c.label} ended {side.isAmong ? `among the ${word}` : word}: <Than choice={c} replay={replay} form={isFirst && i === 0 ? 'full' : 'plain'} />.{' '}
        </span>
      ))}
    </>
  );
}

/** Which policies ended furthest from actual on the cumulative chart (Behaviour 22). */
export function BuildUpSentence({ replay }: { replay: ReplayResult }) {
  const actual = actualOf(replay);
  const { lowest, highest } = buildUp(policyChoices(replay), actual?.total ?? NO_MONEY);
  const isPingNamed = [lowest, highest].some((side) => side?.named.some((c) => c.isPing));
  return (
    <Sentence>
      {lowest && <Side side={lowest} word="lowest" replay={replay} isFirst />}
      {highest && <Side side={highest} word="highest" replay={replay} isFirst={!lowest} />}
      {!lowest && !highest && <>No policy moved more than {TIE_PERCENT} away from what was paid at API prices. </>}
      {isPingNamed && <>{PING_NOTE}.</>}
    </Sentence>
  );
}

/** When a ping stopped being worth sending, from the value-of-the-next-ping curve (Behaviour 23). */
export function PingWorthSentence({ charts }: { charts: Charts }) {
  const worth = pingWorth(charts.nextPing);
  return (
    <Sentence>
      {worth.kind === 'never' && <>A ping was never worth its cost at API prices, however long you were away. </>}
      {worth.kind === 'always' && <>A ping stayed worth its cost at API prices for the full 8 hours away. </>}
      {worth.kind === 'until' && (
        <>
          A ping stopped being worth its cost at API prices after{' '}
          <Tip tip={`the time away at which P x penalty - ping cost first falls to zero or below, from ${charts.nonBusyCount} non-busy away gaps (at least ${MIN_HISTORY} are needed)`}>{formatMinutes(worth.minutes)}</Tip> away.{' '}
        </>
      )}
      {PING_NOTE}.
    </Sentence>
  );
}

const PHRASES: Record<ZoneAction, string> = {
  nothing: 'do nothing: it is still warm',
  cold: 'let it go cold',
  oneHour: 'be on the 1-hour window',
  pings: 'keep it warm with pings',
};

const WITHOUT: Record<ZoneAction, string> = { nothing: 'doing nothing', cold: 'letting it go cold', oneHour: 'the 1-hour window', pings: 'pings' };

/** The zones read out in order, for a ping zone that cachewise sends none and what is cheapest there without them, then that the cheapest is at API prices (Behaviour 10, Failure 38; e2-tokens-first Behaviour 7). */
export function ZonesSentence({ charts, median }: { charts: Charts; median: MedianPrefix }) {
  const { zones } = charts;
  const edgeTip = `a length of gap at which the cheapest of the three costs changes, at the median prefix of ${median.tokens} tokens (${median.model})\n${priceTip(median.model, median.price)}`;
  const edge = (minutes: number) => <Tip tip={edgeTip}>{formatEdge(minutes)}</Tip>;
  return (
    <Sentence>
      {zones.map((z, i) => (
        <span key={z.fromMin}>
          {i === 0 && <>Under {edge(z.toMin)}, </>}
          {i > 0 && i < zones.length - 1 && <>Up to {edge(z.toMin)}, </>}
          {i > 0 && i === zones.length - 1 && <>Past {edge(z.fromMin)}, </>}
          {PHRASES[z.action]}.{' '}
        </span>
      ))}
      {zones
        .filter((z) => z.action === 'pings')
        .map((z) => (
          <span key={z.fromMin}>
            {PING_NOTE}; from {edge(z.fromMin)} to {edge(z.toMin)} the cheapest choice without them is {joinNames(z.without.map((a) => WITHOUT[a]))}.{' '}
          </span>
        ))}
      Each action is the cheapest at API prices for one gap at the median prefix.
    </Sentence>
  );
}

/** Under the strip: what its costs are for, and what it leaves out (Behaviour 15). */
export function ZonesNote({ median }: { median: MedianPrefix }) {
  return (
    <Sentence>
      The costs are for one gap at the median prefix of your history (the conversation a request sends; see{' '}
      <a href={routeFragment({ name: 'guide', section: 'glossary' })}>Prefix</a> in the glossary),{' '}
      <Tip tip={`the middle prefix (reads plus writes) of every priced request in the loaded history, from ${median.model}`}>{formatTokens(median.tokens)}</Tip>. 1-hour writes cost more each time they happen, which the strip leaves out and the ranked bars count.
    </Sentence>
  );
}

/** How often the person outlasted the cache; with no break yet, what a break is (Behaviour 16, Failure 39, 40). */
export function OutlastSentence({ breaks }: { breaks: Break[] }) {
  if (breaks.length === 0) {
    return <Sentence>A break is an away gap that has ended: you sent a prompt after a reply that ended the turn. None has ended yet, so there is nothing to count.</Sentence>;
  }
  const { over5m, over1h, cold } = outlastCounts(breaks);
  return (
    <Sentence>
      <Tip tip="breaks strictly longer than 5 minutes, busy ones included">{over5m}</Tip> of your <Tip tip={BREAKS_TIP}>{countOf(breaks.length, 'break')}</Tip> outlasted 5 minutes and{' '}
      <Tip tip="breaks strictly longer than 1 hour, busy ones included">{over1h}</Tip> outlasted 1 hour;{' '}
      <Tip tip="breaks whose next request in that session is a rewrite caused by expiry, busy ones included">{cold}</Tip> came back to a cold cache.
    </Sentence>
  );
}
