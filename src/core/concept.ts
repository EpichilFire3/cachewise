// Pure: the concept walkthrough's story as data, and the whole picture at any moment of it (spec Behaviour 7 to 13).
import { formatCountdown, formatTokens } from './wording';

export const CONCEPT_TITLE = 'Where this is going: saves for local models';
export const SIMULATION_LABEL = 'Simulation: nothing here is measured or running';
export const MADE_UP_NOTE = 'The names, times and sizes are made up to illustrate it.';

const SECOND = 1000;
/** Every change a beat draws is complete this long before the beat ends, so its still shows the finished picture. */
const SETTLE_MS = 500;
/** A beat's still is its last moment: this long before the next beat starts. */
const BEFORE_NEXT_MS = 100;
const FUSE_SECONDS = 300;
/** The fuse stands at 2:30 in Walk away's still: halfway. */
const FUSE_STILL_SHARE = 0.5;
const SAVING_MS = 2 * SECOND;
const SAVING_TURNS = 2;

const SESSION_NAME = 'refactor-auth';
const MODEL = 'local-8B-q4';
/** Slots the memory bar is measured in, so it is never completely full. */
const MEMORY_SESSIONS = 4;
/** Tokens the disk bar is measured in, so it is never completely full. */
const DISK_TOKENS = 240_000;

const at = (hours: number, minutes: number): number => hours * 60 + minutes;

// Each beat's clock is in minutes of the day, from where it starts to where it settles.
const DEFINITIONS = [
  { id: 'working', name: 'Working', seconds: 4, clock: [at(13, 58), at(14, 2)], caption: 'You and the agent are working. The model holds the session in memory, so each turn is quick.' },
  { id: 'walk-away', name: 'Walk away', seconds: 6, clock: [at(14, 2), at(14, 7)], caption: 'The agent stops and you walk away. A fuse lights: quicksave, then hibernate in 5:00.' },
  { id: 'quicksave', name: 'Quicksave', seconds: 4, clock: [at(14, 7), at(14, 7)], caption: 'You did not come back, so a quicksave writes the session to disk.' },
  { id: 'hibernate', name: 'Hibernate', seconds: 5, clock: [at(14, 7), at(14, 8)], caption: 'Hibernate: the memory is freed, and the session now lives only on disk.' },
  { id: 'hours-pass', name: 'Hours pass', seconds: 4, clock: [at(14, 8), at(17, 40)], caption: 'Hours pass. Nothing runs, and nothing is lost.' },
  { id: 'continue', name: 'Continue', seconds: 8, clock: [at(17, 40), at(17, 40)], caption: 'You come back to a Continue screen. Each save says what it costs to wake.' },
  { id: 'restore', name: 'Restore', seconds: 4, clock: [at(17, 40), at(17, 40)], caption: 'Restore: the save loads in seconds, and the session is warm again.' },
  { id: 'fork', name: 'Fork', seconds: 5, clock: [at(17, 40), at(17, 40)], caption: 'Fork: a second session starts from the same save, to try another approach.' },
] as const;

export type BeatId = (typeof DEFINITIONS)[number]['id'];

export interface Beat {
  id: BeatId;
  name: string;
  caption: string;
  /** Milliseconds into the story where the beat's first moment is, and where the next beat's is. */
  start: number;
  end: number;
  clock: readonly [from: number, to: number];
}

export const BEATS: readonly Beat[] = DEFINITIONS.map((definition, i) => {
  const start = DEFINITIONS.slice(0, i).reduce((sum, { seconds }) => sum + seconds * SECOND, 0);
  return { ...definition, start, end: start + definition.seconds * SECOND };
});

export const BEAT_IDS: readonly BeatId[] = DEFINITIONS.map(({ id }) => id);
export const LAST_BEAT = BEATS.length - 1;
export const STORY_MS = BEATS.reduce((sum, beat) => sum + (beat.end - beat.start), 0);

export function beatOf(index: number): Beat {
  const beat = BEATS[Math.min(Math.max(index, 0), LAST_BEAT)];
  if (!beat) throw new Error('the story has no beats');
  return beat;
}

/** The beat a moment belongs to: from its first moment up to, and not including, the next beat's. */
export const beatIndexAt = (ms: number): number => Math.max(0, BEATS.findLastIndex((beat) => beat.start <= ms));

/** The share of a beat's change that has happened: 0 at its first moment, 1 from half a second before it ends. */
const progress = (beat: Beat, ms: number): number => Math.min(1, Math.max(0, (ms - beat.start) / (beat.end - beat.start - SETTLE_MS)));

/** The one moment that stands for a beat: the first for Working, the fuse at 2:30 for Walk away, the story's end for Fork, and the end of the others. */
export function stillOf(index: number): number {
  const beat = beatOf(index);
  if (beat.id === 'working') return beat.start;
  if (beat.id === 'walk-away') return beat.start + (beat.end - SETTLE_MS - beat.start) * FUSE_STILL_SHARE;
  return beat.id === 'fork' ? STORY_MS : beat.end - BEFORE_NEXT_MS;
}

export const STILLS: readonly number[] = BEATS.map((_, i) => stillOf(i));

export type CardState = 'agent working' | 'waiting for you' | 'hibernated' | 'restoring';

export interface SessionCard {
  name: string;
  model: string;
  state: CardState;
  turns: number;
  /** The turn marked "restored", which joins the others once the save has loaded. */
  hasRestoredTurn: boolean;
  /** How full the warmth meter is: full in memory, empty on disk only. */
  warmth: number;
  place: 'in memory' | 'on disk only';
  note: string | null;
}

export interface Bar {
  /** 0 to under 1: memory in proportion to the sessions held, disk to the tokens of the saves held. */
  fill: number;
  text: string;
}

export interface SaveCard {
  kind: string;
  name: string;
  model: string;
  /** When the session was left, as a clock time. */
  left: string;
  size: string;
  sizeWorking: string;
  what: string;
  /** "Wake in 4 s, or 3 min 5 s to read it all again", the two times separately for their workings. */
  wake: string;
  restore: string;
  reread: string;
  restoreWorking: string;
  rereadWorking: string;
}

export interface Picture {
  /** Index of the beat in BEATS. */
  beat: number;
  clock: string;
  /** Null in the Continue beat, where the save cards stand in its place. */
  session: SessionCard | null;
  memory: Bar | null;
  disk: Bar | null;
  fuse: { secondsLeft: number; text: string; share: number; working: string } | null;
  save: { state: 'saving' | 'saved'; text: string; degrees: number } | null;
  saves: SaveCard[] | null;
  fork: { progress: number; block: string; second: SessionCard } | null;
}

const ILLUSTRATIVE = 'illustrative, not measured on your machine';
const REREAD_TOKENS_PER_SECOND = 260;
const RESTORE_RATE = { tokens: 48_000, seconds: 4 };

const SAVES = [
  { kind: 'Quicksave', name: SESSION_NAME, left: at(14, 7), tokens: 48_000, what: 'Overwrites the last quicksave.' },
  { kind: 'Named save', name: 'before the refactor', left: at(11, 30), tokens: 32_000, what: 'A moment you labelled to come back to.' },
  { kind: 'Checkpoint before risk', name: 'before compacting', left: at(13, 20), tokens: 64_000, what: 'Made just before something hard to undo.' },
] as const;

/** The two older saves are the Named save and the Checkpoint before risk. */
const OLDER_SAVE_TOKENS = SAVES[1].tokens + SAVES[2].tokens;
const QUICKSAVE_TOKENS = SAVES[0].tokens;

export const restoreSeconds = (tokens: number): number => Math.round((tokens * RESTORE_RATE.seconds) / RESTORE_RATE.tokens);
export const rereadSeconds = (tokens: number): number => Math.round(tokens / REREAD_TOKENS_PER_SECOND);

/** Whole seconds as "4 s" or "3 min 5 s". */
export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)} min${rest > 0 ? ` ${rest} s` : ''}`;
}

const formatClock = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The sentence round a save's two times, in parts so the screen can put each time's working on it; `SaveCard.wake` joins them. */
export const WAKE_SENTENCE = { lead: 'Wake in ', between: ', or ', tail: ' to read it all again' };

function saveCard({ kind, name, left, tokens, what }: (typeof SAVES)[number]): SaveCard {
  const restore = formatSeconds(restoreSeconds(tokens));
  const reread = formatSeconds(rereadSeconds(tokens));
  return {
    kind,
    name,
    model: MODEL,
    left: formatClock(left),
    size: formatTokens(tokens),
    sizeWorking: `${formatTokens(tokens)} is made up for this story\n${ILLUSTRATIVE}`,
    what,
    wake: `${WAKE_SENTENCE.lead}${restore}${WAKE_SENTENCE.between}${reread}${WAKE_SENTENCE.tail}`,
    restore,
    reread,
    restoreWorking: [
      `${formatTokens(tokens)} at the assumed rate of ${formatTokens(RESTORE_RATE.tokens)} in ${RESTORE_RATE.seconds} seconds, rounded to the second: ${restore}`,
      ILLUSTRATIVE,
    ].join('\n'),
    rereadWorking: [
      `${formatTokens(tokens)} at ${REREAD_TOKENS_PER_SECOND} tokens a second, the speed one paper measured on a laptop, rounded to the second: ${reread}`,
      ILLUSTRATIVE,
    ].join('\n'),
  };
}

const BASE_CARD: SessionCard = { name: SESSION_NAME, model: MODEL, state: 'waiting for you', turns: 6, hasRestoredTurn: false, warmth: 1, place: 'in memory', note: null };

const sessionCount = (n: number): string => (n === 0 ? 'no sessions' : `${n} ${n === 1 ? 'session' : 'sessions'}`);
const memoryBar = (held: number, sessions: number): Bar => ({ fill: sessions / MEMORY_SESSIONS, text: sessionCount(held) });
const olderSaves: Bar = { fill: OLDER_SAVE_TOKENS / DISK_TOKENS, text: '2 older saves' };
const allSaves: Bar = { fill: (OLDER_SAVE_TOKENS + QUICKSAVE_TOKENS) / DISK_TOKENS, text: '3 saves' };

const EMPTY: Picture = { beat: 0, clock: '', session: null, memory: null, disk: null, fuse: null, save: null, saves: null, fork: null };

/** The whole picture at a moment of the story. It depends on the moment alone, so any route to a moment draws the same picture. */
export function pictureAt(ms: number): Picture {
  const moment = Math.min(Math.max(ms, 0), STORY_MS);
  const index = beatIndexAt(moment);
  const beat = beatOf(index);
  const p = progress(beat, moment);
  const [from, to] = beat.clock;
  const picture: Picture = { ...EMPTY, beat: index, clock: formatClock(Math.floor(from + (to - from) * p)) };
  const held = { ...BASE_CARD };

  switch (beat.id) {
    case 'working':
      return { ...picture, session: { ...held, state: 'agent working', turns: 3 + Math.floor(3 * p) }, memory: memoryBar(1, 1), disk: olderSaves };
    case 'walk-away': {
      const secondsLeft = Math.round(FUSE_SECONDS * (1 - p));
      const text = `quicksave, then hibernate in ${formatCountdown(secondsLeft * SECOND)}`;
      const working = [`${formatCountdown(secondsLeft * SECOND)} of the 5:00 fuse left`, 'the idea document\'s example waits 5 minutes before it saves', ILLUSTRATIVE].join('\n');
      return { ...picture, session: held, memory: memoryBar(1, 1), disk: olderSaves, fuse: { secondsLeft, text, share: 1 - p, working } };
    }
    case 'quicksave': {
      const isSaving = moment - beat.start < SAVING_MS;
      const save = isSaving
        ? { state: 'saving' as const, text: 'saving', degrees: Math.round(((moment - beat.start) / SAVING_MS) * 360 * SAVING_TURNS) % 360 }
        : { state: 'saved' as const, text: 'saved', degrees: 0 };
      return { ...picture, session: held, memory: memoryBar(1, 1), disk: olderSaves, save };
    }
    case 'hibernate': {
      const warmth = 1 - p;
      const session: SessionCard = { ...held, state: 'hibernated', warmth, place: warmth > 0 ? 'in memory' : 'on disk only' };
      const disk: Bar = { fill: (OLDER_SAVE_TOKENS + p * QUICKSAVE_TOKENS) / DISK_TOKENS, text: p < 1 ? olderSaves.text : allSaves.text };
      return { ...picture, session, memory: memoryBar(p < 1 ? 1 : 0, warmth), disk };
    }
    case 'hours-pass':
      return { ...picture, session: { ...held, state: 'hibernated', warmth: 0, place: 'on disk only' }, memory: memoryBar(0, 0), disk: allSaves };
    case 'continue':
      return { ...picture, saves: SAVES.map(saveCard) };
    case 'restore': {
      const isLoaded = p >= 1;
      const session: SessionCard = { ...held, state: isLoaded ? 'waiting for you' : 'restoring', warmth: p, place: p > 0 ? 'in memory' : 'on disk only', hasRestoredTurn: isLoaded };
      return { ...picture, session, memory: memoryBar(isLoaded ? 1 : 0, p), disk: allSaves };
    }
    case 'fork': {
      const second: SessionCard = { ...held, name: `${SESSION_NAME}, second approach`, note: 'from the same save', hasRestoredTurn: false };
      const block = `${SAVES[0].kind} ${formatClock(SAVES[0].left)}`;
      return { ...picture, session: { ...held, hasRestoredTurn: true }, memory: memoryBar(p < 1 ? 1 : 2, 1 + p), disk: allSaves, fork: { progress: p, block, second } };
    }
  }
}
