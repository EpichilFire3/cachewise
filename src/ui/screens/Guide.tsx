import { useEffect, type ReactNode } from 'react';
import { causeName } from '../../core/wording';
import { Column } from '../components/Column';
import { CostsNote } from '../components/CostsNote';
import { Count } from '../components/Figure';
import { GuideHeading } from '../components/GuideHeading';
import { GUIDE_SECTIONS, guideHeadingId, routeFragment, type GuideSection } from '../lib/route';
import { HowItWorks } from './HowItWorks';

const GLOSSARY: [term: string, definition: ReactNode][] = [
  ['Prefix', "Everything a request sends ahead of Claude's reply: the tools, the system prompt and the conversation so far, in that order. It is the request's uncached input, cache reads and cache writes added up; output tokens are not part of it. The cache matches it from the start, so a change near the start makes everything after it a new write. Home and the time-away slider call it the conversation."],
  ['Cache window', "How long a cache entry lives after the start of the request that wrote or read it: 5 minutes or 1 hour. Claude Code chooses it per request, and each request's cache write records which one it got. Not the model's context window."],
  ['Warmth', "The share of a cache timeline's window that is still left at a given moment: 1 at its last request, 0 at expiry and after."],
  ['Request gap', 'Wall time between two consecutive requests on the same cache timeline, from one reply to the next. Whether a rewrite was an expiry is judged from the start of one request to the start of the next, because the cache is counted from when a request starts.'],
  ['Away gap', "The time from a reply that ends the agent's turn (it is waiting for you) to your next prompt in that session. Wakeups do not end it."],
  ['Wakeup', 'A request inside an away gap that none of your prompts caused. Its cause is a task notification, a subagent hand-back, a scheduled wakeup or other.'],
  ['Rewrite', <>Tokens a request wrote to the cache that the request before it had already cached and this one did not read: the previous request on its cache timeline, or for the first request after a compaction, the last request before the compaction. Counted when they are more than 5% of what was cached and at least <Count n={2_000} />.</>],
  ['Rewrite cause', "Why a rewrite happened: compaction (read as Conversation compacted), expiry (Cache timed out), model switch (Model changed), early prefix change (Start of the prompt changed, with what changed) or unknown (Cause not found, with its reason). Recorded when Claude Code's log names it, worked out otherwise. Not the cause of a wakeup."],
  ['Break', 'An away gap that has ended: the time from a reply that ended the turn to your next prompt.'],
  ['Return', 'The human prompt that ends an away gap: the moment you come back to a waiting session. Home counts the returns of the last 7 days.'],
  ['Cold return', 'A return (the prompt that ends a break) whose first request made a rewrite because the cache window had expired: you came back after the cache had gone cold. A return after a compaction or a wakeup is judged by the same request.'],
  ['Read from scratch', 'What Home, the time-away slider and the first sentence of a Live card say when the next message after the cache went cold makes Claude Code read the whole conversation again. The technical word is rewrite; "re-read" is the cheap read of a warm cache.'],
  ['Just went cold', 'Said of a session whose cache window ended 30 minutes ago or less and which has no subagent run still warm. Live keeps its card, in a group of that name, until the 30 minutes are over.'],
  ['Connected', 'What a setup step is once its route has received a post since cachewise started: the status line report for step one, the hook post for step two. Kept in memory only, so a restart waits for the next post.'],
  ['Verdict', "One sentence that answers a screen's question from the loaded history and names how much history it rests on."],
  ['Tie', 'Two costs that differ by at most 2% of what was actually paid. A choice beats what you did only when it costs less by more than a tie.'],
  ['Policy', 'A rule for what happens to a cache timeline across gaps, such as always the 5-minute window, always the 1-hour window, or keep-warm pings. Replays compare policies.'],
  ['Replay', 'Pricing past cache timelines again as if a given policy had been in force.'],
  ['Break-even', "Where a ping pays for itself: the chance you come back, times the penalty it avoids, equals the ping's cost."],
  ['Ping', 'A keep-warm request: a read of the last cached prefix with a few output tokens, sent before the window runs out so the cache stays warm.'],
  ['Exposure', 'What a change that rewrites the cache would cost if made now: a model switch for the session it is made in, a tools or plugin change for every warm session at once. An upper bound, since some changes (deferred MCP tools) rewrite nothing.'],
  ['Estimate', "A dollar figure with a tilde: what the same tokens would cost on Anthropic's pay-per-token API, from the price file. On a Pro or Max plan it is not a bill: it is a yardstick for comparing one choice with another."],
  ['Price range', "Two dollar figures, from 0.8x to 1.25x of a model's listed price, because that price is not verified. It is in the figure's tooltip; a figure whose two ends read the same has none."],
];

function Section({ id, children }: { id: GuideSection; children: ReactNode }) {
  return (
    <section className="panel">
      <GuideHeading section={id} />
      {children}
    </section>
  );
}

/** The Guide: how to use cachewise first, the theory behind it last. A section's fragment (`#/guide/hooks`) moves focus to its title. */
export function Guide({ section }: { section?: GuideSection }) {
  useEffect(() => {
    if (section) document.getElementById(guideHeadingId(section))?.focus();
  }, [section]);

  return (
    <Column title="Guide">
      <CostsNote />
      <section className="panel">
        <h2>In this guide</h2>
        <nav aria-label="Guide sections">
          <ol>
            {GUIDE_SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={routeFragment({ name: 'guide', section: s.id })}>{s.label}</a>
              </li>
            ))}
          </ol>
        </nav>
      </section>
      <Section id="using">
        <p>
          cachewise reads the logs Claude Code keeps on this computer and shows what prompt caching saved you and what it cost. It only reads them: it changes nothing in Claude Code&apos;s folder,
          sends nothing off this machine, and writes only to its own home folder (its settings, a parse cache and your marks).
        </p>
        <p>cachewise is an independent project, not affiliated with or endorsed by Anthropic.</p>
        <p>
          Where this is going: <a href={routeFragment({ name: 'concept' })}>a simulation of saves for local models</a>.
        </p>
      </Section>
      <Section id="first-visit">
        <p>
          Start on <a href={routeFragment({ name: 'home' })}>Home</a>: what cachewise is, a slider that shows what a break costs, and what the breaks of the last 7 days cost you. Next, <a href={routeFragment({ name: 'live' })}>Live</a>: one card for each session running now, with how warm its cache is. Then open{' '}
          <a href={routeFragment({ name: 'continue' })}>Continue</a>, a card for each past session you can pick up again, with what waking it costs and a button that copies the command that reopens it, or{' '}
          <a href={routeFragment({ name: 'sessions' })}>All sessions</a>, every past session with its cost, and open one to see its requests, away gaps and rewrites. Finish on{' '}
          <a href={routeFragment({ name: 'replay' })}>Replay</a>: it prices your past sessions again as if another policy had been in force, such as always using the 1-hour cache window or
          sending keep-warm pings.
        </p>
      </Section>
      <Section id="live-card">
        <p>
          Each card opens with one sentence that says what to do. While Claude is working there is nothing to do: each request it sends keeps the cache warm. While it waits for you and the cache is warm, the sentence gives the
          time to reply by and what the next message reads from scratch after that. Once the cache is cold, it gives the time it went cold and what the next message reads from scratch. The cost in the sentence is its tokens first and their
          dollars beside them, priced at the cache write price of the session&apos;s window; hover it for the exact count and the range.
        </p>
        <p>
          The sentence has two sources. A card that is waiting and warm says under it either what your own breaks say, once cachewise has counted 30 of them (&quot;Going by your history, it is worth returning&quot; or &quot;it is fine to let it cool&quot;), or that the advice is from
          prices, not yet from your history, with how many breaks it has seen out of 30. A break counts when it has ended and no background task ran during it.
        </p>
        <p>
          The state beside the name says what the session is doing: agent working (Claude is mid-turn, or you have sent a prompt since it finished), waiting for you (Claude has finished and the cache is cooling), or cold (the window has run out). The meter, the
          bar under the sentence and the history line, is the cache&apos;s warmth: full right after a request, empty when the cache window runs out. The countdown under it is the time left. Cards with something to do come first: waiting ones, the one whose window ends soonest at the top, then working ones, then cold ones that are not in the Just went cold group, which comes last.
        </p>
        <p>
          The fuse is the thin line beside the countdown when a notification is pending, with the time it will be sent and a Cancel button. It burns down to the moment the notification is sent: full at the session&apos;s last request, empty when it fires. It
          goes with the notification, at that time or when you cancel.
        </p>
        <p>
          Details is one fold on each card, printed in full in Accessible mode. It holds the wake cost now (re-reads) and after expiry (rewrites, costing the penalty more, because the whole conversation is written to the cache again), the last request&apos;s tokens with its reply,
          the cost of switching model here now, Claude Code&apos;s own reading of the cache, and the subagent runs that have gone cold. When Claude Code&apos;s reading disagrees with cachewise&apos;s it is shown under the time left instead, marked as differing.
        </p>
        <p>
          Across your sessions, the last panel, holds the exposure: what a change that rewrites the cache would cost if made now, such as a model switch for this session or a tools or plugin change for every warm session at once. Check plan usage there reads your plan&apos;s usage limits.
        </p>
        <p>
          A session whose cache window ended 30 minutes ago or less, with no subagent run still warm, moves to a group called Just went cold, with its card as it was, and stays on screen until the 30 minutes are over, also after a reload. With nothing running, Live says so and
          points to Continue, which has the command that reopens a session, and to Home.
        </p>
      </Section>
      <Section id="ranges">
        <p>Every cost leads with its tokens, because tokens are what a subscription spends. The dollars beside them are an estimate of the cost of those tokens.</p>
        <p>
          The estimate is what the same tokens would cost on Anthropic&apos;s pay-per-token API. On a Pro or Max plan it is a yardstick for comparing one choice with another, not a bill.
        </p>
        <p>
          Every figure comes from the price file. A model whose entry is not verified against the published prices has a range, from 0.8x to 1.25x of its listed price, shown when you hover the figure. A
          range whose two ends read the same is not shown.
        </p>
      </Section>
      <Section id="hooks">
        <p>
          Without them, cachewise learns of a request when Claude Code writes it to the log. The notify hook tells cachewise the moment a turn ends, so it can warn you before the cache goes
          cold. The status line snippet passes Claude Code&apos;s own cache reading to cachewise. <a href={routeFragment({ name: 'setup' })}>Set up in two steps</a> on Home shows the text to paste for each and says when the first
          report has arrived; <a href={routeFragment({ name: 'settings' })}>Settings</a> has the switches, and each one says what it turns on:
        </p>
        <ul>
          <li>Accessible mode prints every figure in full, every icon label and colour word as text and shows every action all the time.</li>
          <li>Claude Code hook route lets a hook event make cachewise read the log early.</li>
          <li>Notify hook sends a notification the chosen number of minutes before a cache goes cold, with the wake cost.</li>
          <li>Notify channel picks the browser or Windows for that notification, and the other when it cannot deliver.</li>
          <li>Rewrite alerts notify you when a new request rewrites <Count n={20_000} /> or more for {causeName('model switch')}, {causeName('early prefix change')} or {causeName('unknown')}.</li>
        </ul>
      </Section>
      <Section id="glossary">
        <dl className="report glossary">
          {GLOSSARY.map(([term, definition]) => (
            <div key={term} className="row">
              <dt>{term}</dt>
              <dd>{definition}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <HowItWorks />
    </Column>
  );
}
