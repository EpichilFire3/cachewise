import { NO_MONEY } from '../../core/pricing';
import type { ReplayResult } from '../../core/replay';
import { outlastCounts, type Break } from '../../core/breaks';
import type { Charts, MedianPrefix, ZoneAction } from '../../core/replayCharts';
import { buildUp, pingWorth, policyChoices, replayVerdict, settingChoices, TIE, type BuildUpSide, type Choice, type Verdict } from '../../core/verdict';
import { costTotal, countOf, difference, differenceAmount, differenceRange, differenceWords, exactCount, figureTip, formatCount, priced, unpricedTokens } from '../../core/wording';
import { Count, Statement } from '../components/Figure';
import { Tip } from '../components/Tip';
import { useDisplayMode } from '../lib/displayMode';
import { formatMinutes } from '../lib/format';
import { routeFragment } from '../lib/route';

const PING_NOTE = 'cachewise does not send pings';
export const PING_EXPLAINED = 'A ping is a tiny request sent while you are away, only to keep the cache from running out.';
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

/** "wrote 1.0M fewer tokens to the cache (~$2.64 less) than what you did", each figure with its tooltip. */
function Than({ choice, replay }: { choice: Choice; replay: ReplayResult }) {
  const isExact = useDisplayMode() === 'accessible';
  const diff = difference(choice, actualOf(replay));
  const { lead, count, tail } = differenceWords(diff);
  const range = differenceRange(diff);
  return (
    <>
      {lead}
      {count !== null && (
        <Tip tip={figureTip(count, null)} full={exactCount(count)}>
          {formatCount(count)}
        </Tip>
      )}
      {tail}{' '}
      (
      <Tip tip={range ? `${range}.` : ''} full={differenceAmount(diff, isExact)}>
        {differenceAmount(diff)}
      </Tip>
      ) than what you did
    </>
  );
}

/** What a verdict rests on: "over your 12 breaks in 3 sessions", or "with no breaks yet in 3 sessions" (Behaviour 1, Failure 39, 40). */
function History({ counts }: { counts: ReplayResult['counts'] }) {
  const sessions = countOf(counts.sessions, 'session');
  if (counts.breaks === 0) return <>with no breaks yet in {sessions}</>;
  return (
    <>
      over your {countOf(counts.breaks, 'break')} in {sessions}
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
    return <p>There is no priced request to compare yet. This fills in as Claude Code runs on a model that has a price.</p>;
  }
  const { lead, windows } = verdict;
  const history = <History counts={replay.counts} />;
  return (
    <>
      <p className="verdict">
        {lead === null ? (
          <>
            What you did was as cheap as any other policy {history}: none would have saved more than {TIE_PERCENT}.
          </>
        ) : (
          <>
            <Named verdict={verdict} /> {history}: <Than choice={lead} replay={replay} />.
          </>
        )}
      </p>
      {windows !== null && (
        <>
          <p>{PING_NOTE}; this is what they would have done.</p>
          <p>{PING_EXPLAINED}</p>
          <p>
            {windows.length === 0 ? (
              <>No cache window you can set would have saved more than {TIE_PERCENT}.</>
            ) : (
              <>
                Of the cache windows you can set, {joinNames(windows.map((c) => c.label))} {windows.length === 1 ? 'was' : 'were'} cheapest: <Than choice={windows[0] as Choice} replay={replay} />.
              </>
            )}
          </p>
        </>
      )}
    </>
  );
}

/** Opens "Which policy is cheapest?" with the verdict's answer. */
export function CheapestSentence({ replay }: { replay: ReplayResult }) {
  const verdict = verdictOf(replay);
  if (!verdict) return null;
  const { lead } = verdict;
  return (
    <p>
      {lead === null ? (
        <>What you did was as cheap as any of these: none would have saved more than {TIE_PERCENT}.</>
      ) : (
        <>
          <Named verdict={verdict} />: <Than choice={lead} replay={replay} />.
        </>
      )}
    </p>
  );
}

/** What the same requests would have cost with no caching, as a cost statement; no chart draws it (Behaviour 8). */
export function NoCachingSentence({ replay }: { replay: ReplayResult }) {
  const isExact = useDisplayMode() === 'accessible';
  const { total, inputs } = replay.noCaching;
  const cost = costTotal(total, inputs);
  return (
    <p>
      With no caching, the same requests would have cost <Statement {...priced(cost)} />
      {unpricedTokens(cost, isExact)}.
    </p>
  );
}

function Side({ side, word, replay }: { side: BuildUpSide; word: string; replay: ReplayResult }) {
  return (
    <>
      {side.named.map((c) => (
        <span key={c.id}>
          {c.label} ended {side.isAmong ? `among the ${word}` : word}: <Than choice={c} replay={replay} />.{' '}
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
    <p>
      {lowest && <Side side={lowest} word="lowest" replay={replay} />}
      {highest && <Side side={highest} word="highest" replay={replay} />}
      {!lowest && !highest && <>No policy moved more than {TIE_PERCENT} away from what was paid. </>}
      {isPingNamed && <>{PING_NOTE}.</>}
    </p>
  );
}

/** When a ping stopped being worth sending, from the value-of-the-next-ping curve (Behaviour 23). */
export function PingWorthSentence({ charts }: { charts: Charts }) {
  const worth = pingWorth(charts.nextPing);
  return (
    <p>
      {worth.kind === 'never' && <>A ping was never worth its cost, however long you were away. </>}
      {worth.kind === 'always' && <>A ping stayed worth its cost for the full 8 h away. </>}
      {worth.kind === 'until' && <>A ping stopped being worth its cost after {formatMinutes(worth.minutes)} away. </>}
      {PING_NOTE}.
    </p>
  );
}

const PHRASES: Record<ZoneAction, string> = {
  nothing: 'do nothing: it is still warm',
  cold: 'let it go cold',
  oneHour: 'be on the 1-hour window',
  pings: 'keep it warm with pings',
};

const WITHOUT: Record<ZoneAction, string> = { nothing: 'doing nothing', cold: 'letting it go cold', oneHour: 'the 1-hour window', pings: 'pings' };

/** The zones read out in order, for a ping zone that cachewise sends none and what is cheapest there without them (Behaviour 10, Failure 38). */
export function ZonesSentence({ charts }: { charts: Charts }) {
  const { zones } = charts;
  return (
    <p>
      {zones.map((z, i) => (
        <span key={z.fromMin}>
          {i === 0 && <>Under {formatMinutes(z.toMin)}, </>}
          {i > 0 && i < zones.length - 1 && <>Up to {formatMinutes(z.toMin)}, </>}
          {i > 0 && i === zones.length - 1 && <>Past {formatMinutes(z.fromMin)}, </>}
          {PHRASES[z.action]}.{' '}
        </span>
      ))}
      {zones
        .filter((z) => z.action === 'pings')
        .map((z) => (
          <span key={z.fromMin}>
            {PING_NOTE}; from {formatMinutes(z.fromMin)} to {formatMinutes(z.toMin)} the cheapest choice without them is {joinNames(z.without.map((a) => WITHOUT[a]))}.{' '}
          </span>
        ))}
      Each action is the cheapest for one gap at the median prefix.
    </p>
  );
}

/** Under the strip: what its costs are for, and what it leaves out (Behaviour 15). */
export function ZonesNote({ median }: { median: MedianPrefix }) {
  return (
    <p>
      The costs are for one gap at the median prefix of your history (the conversation a request sends; see <a href={routeFragment({ name: 'guide', section: 'glossary' })}>Prefix</a> in the glossary), <Count n={median.tokens} />. 1-hour writes cost more each time they
      happen, which the strip leaves out and the ranked bars count.
    </p>
  );
}

/** How often the person outlasted the cache; with no break yet, what a break is (Behaviour 16, Failure 39, 40). */
export function OutlastSentence({ breaks }: { breaks: Break[] }) {
  if (breaks.length === 0) {
    return <p>A break is an away gap that has ended: you sent a prompt after a reply that ended the turn. None has ended yet, so there is nothing to count.</p>;
  }
  const { over5m, over1h, cold } = outlastCounts(breaks);
  return (
    <p>
      {over5m} of your {countOf(breaks.length, 'break')} outlasted 5 min and {over1h} outlasted 1 h; {cold} came back to a cold cache.
    </p>
  );
}
