import { useEffect, type ReactNode } from 'react';
import { typicalOf } from '../../core/howItWorks';
import { useReplay } from '../api/history';
import { Column } from '../components/Column';
import { EarlyChange } from '../components/EarlyChange';
import { GuideHeading } from '../components/GuideHeading';
import { Icon, type IconName } from '../components/Icon';
import { NoLogs } from '../components/NoLogs';
import { RequestTimeline } from '../components/RequestTimeline';
import { StateChip } from '../components/StateChip';
import { useDisplayMode } from '../lib/displayMode';
import { GUIDE_SECTIONS, guideHeadingId, routeFragment, type GuideSection, type Page } from '../lib/route';

const CHANGED_AT = 3;

const STATES: [state: 'working' | 'waiting' | 'cold', line: string][] = [
  ['working', 'Claude is busy. There is nothing to do.'],
  ['waiting', 'Claude waits for you. A reply reuses the cache.'],
  ['cold', 'The cache timed out. The next message re-reads everything.'],
];

const ACTIONS: [action: string, page: Page, link: string][] = [
  ['Reply in time, before the countdown ends', { name: 'live' }, 'Live'],
  ['Get a warning before the cache goes cold', { name: 'setup' }, 'Connect Claude Code'],
  ['Reopen a past session', { name: 'continue' }, 'Continue'],
  ['Archive a session you are done with', { name: 'continue' }, 'Continue'],
  ['Change the cache setting when another is cheaper', { name: 'replay' }, 'What-if'],
];

const SCREENS: [name: 'live' | 'continue' | 'replay' | 'concept' | 'settings', icon: IconName, label: string, line: string][] = [
  ['live', 'radio', 'Live', 'Running sessions and their countdowns.'],
  ['continue', 'rotate-ccw', 'Continue', 'Past sessions, ready to reopen.'],
  ['replay', 'split', 'What-if', 'Cheaper cache settings for your own history.'],
  ['concept', 'lightbulb', 'Reimagined agents', 'What an agent managing its cache could look like.'],
  ['settings', 'settings', 'Settings', 'Warnings, connections and prices.'],
];

const GLOSSARY: [term: string, definition: ReactNode][] = [
  [
    'Cache',
    <>
      The model&apos;s short-term memory of your conversation. See <a href={routeFragment({ name: 'home' })}>Home</a>.
    </>,
  ],
  ['Warm', 'The cache is still there, so a reply reuses it.'],
  ['Cold', 'The cache timed out, so a reply re-reads everything.'],
  ['Token', 'The unit a model reads and writes, about four characters.'],
  ['Re-read', 'Reading the conversation in full again instead of reusing it.'],
  ['Cache window', 'How long the cache lasts after a message: 5 minutes or 1 hour.'],
  ['Estimate', 'A dollar figure with a tilde, worked out from pay-per-token prices.'],
  ['Break', "The time from Claude finishing its turn to your next message."],
  ['Archive', 'Hides a session from Pick up until you restore it.'],
  ['Option', 'A Claude Code setting that What-if prices against what you did.'],
];

function Section({ id, children, isWide = false }: { id: GuideSection; children: ReactNode; isWide?: boolean }) {
  return (
    <section className={isWide ? 'panel wide' : 'panel'}>
      <GuideHeading section={id} />
      {children}
    </section>
  );
}

/** Why the start of a conversation matters and the requests in order, from the loaded history's numbers or made-up ones. */
function Advanced() {
  const { data, isPending, error } = useReplay();
  if (isPending) return <p role="status">Loading...</p>;
  if (error) return <p role="alert">Could not load the replay numbers: {error.message}</p>;
  const { how, isExample } = typicalOf(data);
  return (
    <>
      {!data.found && <NoLogs logDir={data.logDir} isInGuide />}
      {isExample && (
        <p className="empty">
          These are made-up numbers: no request in the history has a price. <a href={routeFragment({ name: 'settings' })}>Settings</a> lists the models that have one.
        </p>
      )}
      <h3>Why the start of a conversation matters</h3>
      <EarlyChange tokens={how.tokens} changedAt={CHANGED_AT} />
      <h3>{isExample ? 'A made-up row of requests' : 'Your requests in order'}</h3>
      <RequestTimeline requests={how.requests} />
    </>
  );
}

/** The Guide: the three states, what you can do, the screens and ten terms. A section's fragment (`#/guide/glossary`) moves focus to its title. */
export function Guide({ section }: { section?: GuideSection }) {
  const isExact = useDisplayMode() === 'accessible';
  useEffect(() => {
    if (section) document.getElementById(guideHeadingId(section))?.focus({ preventScroll: true });
  }, [section]);

  return (
    <Column title="Guide" isPaired>
      <nav className="panel" aria-label="Guide sections">
        <ol>
          {GUIDE_SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={routeFragment({ name: 'guide', section: s.id })}>{s.label}</a>
            </li>
          ))}
        </ol>
      </nav>
      <Section id="states">
        <ul className="plain">
          {STATES.map(([state, line]) => (
            <li key={state}>
              <StateChip state={state} /> {line}
            </li>
          ))}
        </ul>
      </Section>
      <Section id="actions">
        <ul>
          {ACTIONS.map(([action, page, link]) => (
            <li key={action}>
              {action}: <a href={routeFragment(page)}>{link}</a>
            </li>
          ))}
        </ul>
      </Section>
      <Section id="screens">
        <ul className="plain">
          {SCREENS.map(([name, icon, label, line]) => (
            <li key={name}>
              <Icon name={icon} /> <a href={routeFragment({ name })}>{label}</a>: {line}
            </li>
          ))}
        </ul>
      </Section>
      <Section id="glossary" isWide>
        <dl className="report glossary">
          {GLOSSARY.map(([term, definition]) => (
            <div key={term} className="row">
              <dt>{term}</dt>
              <dd>{definition}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section id="advanced" isWide>
        <details open={isExact || undefined}>
          <summary>Why the start matters, and requests in order</summary>
          <div className="details">
            <Advanced />
          </div>
        </details>
      </Section>
    </Column>
  );
}
