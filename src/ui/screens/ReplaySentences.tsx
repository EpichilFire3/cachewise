import { MIN_HISTORY } from '../../core/keepWarm';
import { NO_MONEY } from '../../core/pricing';
import type { ReplayResult } from '../../core/replay';
import type { Charts } from '../../core/replayCharts';
import { buildUp, pingWorth, policyChoices, replayVerdict, settingChoices, TIE, type BuildUpSide, type Choice } from '../../core/verdict';
import { costTotal, difference, differenceSentence, totalStatement, unpricedTokens } from '../../core/wording';
import { Sentence } from '../components/Sentence';
import { Tip } from '../components/Tip';
import { costTip, differenceTip, formatMinutes } from '../lib/format';

const PING_NOTE = 'cachewise does not send pings';
const TIE_PERCENT = `${TIE * 100}%`;

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

const joinNames = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

const actualOf = (replay: ReplayResult) => replay.policies.find((p) => p.id === 'actual');

/** "Smart keep-warm: wrote ... than what you did", the difference with its working. */
function Than({ choice, replay }: { choice: Choice; replay: ReplayResult }) {
  const actual = actualOf(replay);
  const diff = difference(choice, actual);
  return (
    <>
      <Tip tip={differenceTip(choice.label, choice, actual, diff)}>{differenceSentence(diff)}</Tip> than what you did
    </>
  );
}

/** What a verdict rests on: "over your 12 breaks in 3 sessions", or "with no breaks yet in 3 sessions" (Behaviour 1, Failure 39, 40). */
function History({ counts }: { counts: ReplayResult['counts'] }) {
  const sessions = <Tip tip="sessions in the loaded history">{count(counts.sessions, 'session')}</Tip>;
  if (counts.breaks === 0) return <>with no breaks yet in {sessions}</>;
  return (
    <>
      over your <Tip tip="away gaps that have ended in the loaded history, busy ones included">{count(counts.breaks, 'break')}</Tip> in {sessions}
    </>
  );
}

/** The first panel's sentences: the verdict, and when only ping policies are named, what cachewise would do instead (Behaviour 1 to 5, Failure 38). */
export function ReplayVerdict({ replay }: { replay: ReplayResult }) {
  const actual = actualOf(replay);
  if (!actual || replay.noCaching.inputs.priced === 0) {
    return <Sentence>There is no priced request to compare yet. This fills in as Claude Code runs on a model that has a price.</Sentence>;
  }
  const verdict = replayVerdict([...policyChoices(replay), ...settingChoices(replay)], actual.total);
  const { lead, named, windows } = verdict;
  const history = <History counts={replay.counts} />;
  const names = joinNames(named.map((c) => c.label));
  return (
    <>
      <Sentence className="verdict">
        {lead === null && (
          <>
            What you did was as cheap as any other policy {history}: none would have saved more than {TIE_PERCENT}.
          </>
        )}
        {lead !== null && verdict.kind === 'cheapest' && <>{names} would have been cheapest </>}
        {lead !== null && verdict.kind === 'as-cheap-as-any' && <>{names} would have been as cheap as any policy </>}
        {lead !== null && verdict.kind === 'tie' && <>{names} tie as cheapest </>}
        {lead !== null && (
          <>
            {history}: <Than choice={lead} replay={replay} />.
          </>
        )}
      </Sentence>
      {windows !== null && (
        <>
          <Sentence>{PING_NOTE}; this is what they would have done.</Sentence>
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

/** What the same requests would have cost with no caching, as a cost statement; no chart draws it (Behaviour 8). */
export function NoCachingSentence({ replay }: { replay: ReplayResult }) {
  const { total, inputs } = replay.noCaching;
  const cost = costTotal(total, inputs);
  return (
    <Sentence>
      With no caching, the same requests would have cost{' '}
      <Tip tip={costTip('every prompt token (uncached input, reads and writes) priced as uncached input', inputs)}>{totalStatement(cost, { form: 'full' })}</Tip>
      {unpricedTokens(cost)}.
    </Sentence>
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
    <Sentence>
      {lowest && <Side side={lowest} word="lowest" replay={replay} />}
      {highest && <Side side={highest} word="highest" replay={replay} />}
      {!lowest && !highest && <>No policy moved more than {TIE_PERCENT} away from what was paid. </>}
      {isPingNamed && <>{PING_NOTE}.</>}
    </Sentence>
  );
}

/** When a ping stopped being worth sending, from the value-of-the-next-ping curve (Behaviour 23). */
export function PingWorthSentence({ charts }: { charts: Charts }) {
  const worth = pingWorth(charts.nextPing);
  return (
    <Sentence>
      {worth.kind === 'never' && <>A ping was never worth its cost, however long you were away. </>}
      {worth.kind === 'always' && <>A ping stayed worth its cost for the full 8 hours away. </>}
      {worth.kind === 'until' && (
        <>
          A ping stopped being worth its cost after{' '}
          <Tip tip={`the time away at which P x penalty - ping cost first falls to zero or below, from ${charts.nonBusyCount} non-busy away gaps (at least ${MIN_HISTORY} are needed)`}>{formatMinutes(worth.minutes)}</Tip> away.{' '}
        </>
      )}
      {PING_NOTE}.
    </Sentence>
  );
}
