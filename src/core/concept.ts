// Pure: the concept's nine scenes as an authored script, and the whole stage at any moment of one (spec Behaviour 71 to 79; thinner-break-preview-cache-budget 1 to 12).
import { formatCountdown } from './wording';

export const CONCEPT_TITLE = 'If your agent managed its cache';
export const BANNER = 'Illustration only. None of this exists yet.';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** The share of a step the pointer takes to reach its button; it presses in what is left after PRESS_AT. */
const REACH_BY = 0.6;
const PRESS_AT = 0.75;

export type SceneId = 'save' | 'keep-warm' | 'flush' | 'auto-flush' | 'auto' | 'clean-history' | 'thinner' | 'break-preview' | 'cache-budget';

/** The mock buttons the drawn pointer presses. */
export type Target = 'save' | 'keep-warm' | 'flush' | 'auto' | 'not-now';

export interface Line {
  who: 'you' | 'agent' | 'note' | 'ping';
  text: string;
}

export interface Status {
  state: 'working' | 'waiting' | 'cold';
  /** Milliseconds left of the cache window; null when nothing counts down. */
  left: number | null;
  size: string;
  note: string | null;
}

export interface CacheBar {
  name: string;
  size: string;
  /** 0 to 1. */
  fill: number;
}

export interface Popup {
  /** The headline first. */
  lines: string[];
  buttons: { label: string; target?: Target }[];
}

/** What the mock window holds during a step. */
interface Contents {
  session: string;
  lines: Line[];
  /** What the person has typed and not yet sent. */
  draft: string | null;
  status: Status;
  popup: Popup | null;
  slot: string | null;
  picker: string | null;
  quota: number | null;
  caches: CacheBar[] | null;
  /** One limit over every chat in `caches`, drawn above them; `fill` is 0 to 1. */
  budget?: { label: string; fill: number };
  mode: string | null;
  rows: string[] | null;
  /** The composer holds the mock "Keep warm" button. */
  hasKeepWarmButton: boolean;
}

export interface Stage extends Omit<Contents, 'status'> {
  status: Status & { countdown: string | null };
  /** The button the pointer is making for: `reach` runs 0 to 1, then the button is pressed. */
  pointer: { target: Target; reach: number; isPressed: boolean } | null;
}

interface ScriptStep {
  seconds: number;
  /** At most 16 words. */
  caption: string;
  shows: Contents;
  press?: Target;
  /** A line that joins the transcript once the quota reads 100%. */
  whenFull?: Line;
  /** The countdown and the quota run from the first figure to the second over the step. */
  countdown?: [from: number, to: number];
  quota?: [from: number, to: number];
}

interface ScriptScene {
  id: SceneId;
  title: string;
  today: { text: string; link: 'continue' | 'sessions' | 'replay'; label: string };
  steps: ScriptStep[];
}

const BARE: Omit<Contents, 'session' | 'lines' | 'status'> = { draft: null, popup: null, slot: null, picker: null, quota: null, caches: null, mode: null, rows: null, hasKeepWarmButton: false };

const you = (text: string): Line => ({ who: 'you', text });
const agent = (text: string): Line => ({ who: 'agent', text });
const note = (text: string): Line => ({ who: 'note', text });
const ping = (text: string): Line => ({ who: 'ping', text });

const status = (state: Status['state'], size: string, extra: Partial<Status> = {}): Status => ({ state, size, left: null, note: null, ...extra });

const SAVED_SLOT = 'Saved 14:07, 142K tokens, 310 MB';
const SAVE_POPUP: Popup = { lines: ['Save this for when you come back?'], buttons: [{ label: 'Save', target: 'save' }, { label: 'Not now' }] };
const WORK = [you('Move the token check into the middleware.'), agent('Done. The tests pass.')];
const save = { ...BARE, session: 'refactor-auth', lines: WORK };

const ASKED = [you('Split the report job in two.'), agent('Done. Both halves run.')];
const BACK = "I'll be back at 14:15";
const keeping = { ...BARE, session: 'report-job', lines: ASKED, hasKeepWarmButton: true };
const KEEPING_NOTE = 'Keeping warm until 14:15, 9 pings, ~$0.19';

const CACHES = [
  { name: 'refactor-auth', size: '620K tokens', fill: 1 },
  { name: 'api-tests', size: '310K tokens', fill: 0.5 },
  { name: 'docs-site', size: '190K tokens', fill: 0.3 },
];
const EMPTIED: CacheBar[] = CACHES.map(({ name }) => ({ name, size: '0 tokens', fill: 0 }));
const OUT_OF_QUOTA = note('You are out of quota until 18:00.');
const quotaStage = { ...BARE, session: 'refactor-auth' };

const FLUSH_POPUP: Popup = { lines: ['You cannot use these until then. Free them for others?'], buttons: [{ label: 'Flush 3 caches', target: 'flush' }, { label: 'Keep them' }] };

const summary = { ...BARE, session: 'data-import' };
const LONG_TALK = [you('Now handle the duplicate rows.'), agent('Merged them on import.')];
const SUMMARY_LINE = note('Summary of the conversation so far, 12K tokens.');

const AUTO_ROWS = ['Working hours: 1-hour cache', 'Lunch: keep warm', 'Evenings: save and let go'];
const auto = { ...BARE, session: 'settings', lines: [] as Line[] };
const READS = note('It reads your history: most breaks last 20 to 40 minutes.');

const TESTS = [you('Run the tests again.'), agent('All 42 pass.')];
const PINGS = [ping('ping'), ping('pong'), ping('ping'), ping('pong')];
const clean = { ...BARE, session: 'api-tests' };
const REMOVED = note('4 pings removed');
const SENT = [...TESTS, REMOVED, you('Now update the docs.')];

// Dollar figures of the last three scenes, per million tokens: input $4, cache read $0.20, 5-minute write $5,
// 1-hour write $8, the cheap model $0.10 in and $0.50 out.
const thinner = { ...BARE, session: 'billing-sync' };
const THIN_READY = note('Thin copy ready, 80K tokens');
const THINNED = [note('90K tokens of old test output rewritten to 10K, for ~$0.01'), THIN_READY];

const preview = { ...BARE, session: 'support-bot', lines: WORK };
const ADD_TOOL = 'Add a tool that searches the docs.';
const BREAK_POPUP: Popup = { lines: ['Adding this tool breaks the cache: ~$0.77 extra', 'Next message: ~$0.80 with it, ~$0.03 without.'], buttons: [{ label: 'Add it' }, { label: 'Not now', target: 'not-now' }] };

const budgeted = { ...BARE, session: 'refactor-auth', lines: [] as Line[] };
const WANTED: CacheBar[] = [
  { name: 'refactor-auth', size: '320K tokens', fill: 1 },
  { name: 'report-job', size: '210K tokens', fill: 210 / 320 },
  { name: 'api-tests', size: '160K tokens', fill: 160 / 320 },
];
const KEPT = WANTED.map((cache) => (cache.name === 'report-job' ? { ...cache, size: '0 tokens', fill: 0 } : cache));
const HELD = { label: 'Cache budget: 480K of 500K tokens held', fill: 480 / 500 };

const SCRIPT: readonly ScriptScene[] = [
  {
    id: 'save',
    title: 'Save on idle',
    today: { text: 'A hosted cache cannot be saved. A late return re-reads everything.', link: 'continue', label: 'Continue' },
    steps: [
      { seconds: 3, caption: 'You stop replying, and the cache counts down.', countdown: [60 * MINUTE, 55 * MINUTE], shows: { ...save, status: status('waiting', '142K tokens') } },
      { seconds: 4, caption: 'After 5 minutes idle, the agent offers to save.', press: 'save', shows: { ...save, popup: SAVE_POPUP, status: status('waiting', '142K tokens', { left: 55 * MINUTE }) } },
      { seconds: 4, caption: 'One press keeps what the model has read in a save slot.', shows: { ...save, slot: SAVED_SLOT, status: status('waiting', '142K tokens', { left: 54 * MINUTE }) } },
      { seconds: 3, caption: 'Hours pass. The cache expires and the save stays.', shows: { ...save, slot: SAVED_SLOT, status: status('cold', '0 tokens') } },
      { seconds: 4, caption: 'You come back, and the save loads.', shows: { ...save, slot: SAVED_SLOT, lines: [...WORK, you('Back. Carry on.'), note('0 tokens re-read')], status: status('waiting', '142K tokens', { left: 60 * MINUTE }) } },
    ],
  },
  {
    id: 'keep-warm',
    title: 'Keep warm until',
    today: { text: 'What-if prices what pings would have cost. Nothing sends them.', link: 'replay', label: 'What-if' },
    steps: [
      { seconds: 4, caption: 'Before a break, you press Keep warm.', press: 'keep-warm', countdown: [5 * MINUTE, 4 * MINUTE], shows: { ...keeping, status: status('waiting', '210K tokens') } },
      { seconds: 4, caption: 'You say when you will be back.', shows: { ...keeping, picker: BACK, status: status('waiting', '210K tokens', { left: 4 * MINUTE }) } },
      { seconds: 4, caption: 'The agent shows what staying warm will cost.', shows: { ...keeping, picker: BACK, status: status('waiting', '210K tokens', { left: 4 * MINUTE, note: KEEPING_NOTE }) } },
      { seconds: 4, caption: 'At 14:15 you reply, and the cache is still warm.', shows: { ...keeping, lines: [...ASKED, you('I am back.'), note('~$0.04 instead of ~$1.06')], status: status('waiting', '210K tokens', { left: 5 * MINUTE }) } },
    ],
  },
  {
    id: 'flush',
    title: 'Free your caches',
    today: { text: 'What-if shows the cache your finished sessions left behind.', link: 'replay', label: 'Cache left behind' },
    steps: [
      { seconds: 4, caption: 'Your quota runs out in the middle of the afternoon.', quota: [80, 100], whenFull: OUT_OF_QUOTA, shows: { ...quotaStage, lines: [], status: status('waiting', '620K tokens', { left: 42 * MINUTE }) } },
      { seconds: 6, caption: 'Three chats still hold caches you cannot use.', press: 'flush', shows: { ...quotaStage, lines: [OUT_OF_QUOTA], quota: 100, caches: CACHES, popup: FLUSH_POPUP, status: status('waiting', '620K tokens', { left: 41 * MINUTE }) } },
      { seconds: 4, caption: 'One press hands the memory back.', shows: { ...quotaStage, lines: [OUT_OF_QUOTA, note('Freed 1.1M tokens of provider memory.')], quota: 100, caches: EMPTIED, status: status('cold', '0 tokens') } },
    ],
  },
  {
    id: 'auto-flush',
    title: 'Flush on summary',
    today: { text: 'After a summary, the old cache sits until it expires.', link: 'replay', label: 'Cache left behind' },
    steps: [
      { seconds: 4, caption: 'A long conversation fills the context.', shows: { ...summary, lines: [...LONG_TALK, note('Context is full. Summarising.')], status: status('working', '180K tokens') } },
      { seconds: 4, caption: 'The conversation folds into a short summary.', shows: { ...summary, lines: [SUMMARY_LINE], status: status('working', '12K tokens') } },
      { seconds: 6, caption: 'The old cache goes as soon as the new one is made.', shows: { ...summary, lines: [SUMMARY_LINE, note('The old cache is useless after a summary, so it is dropped at once.')], status: status('waiting', '12K tokens', { left: 5 * MINUTE, note: 'Old 180K cache flushed' }) } },
    ],
  },
  {
    id: 'auto',
    title: 'Auto mode',
    today: { text: 'What-if finds the best setting from your history. You set it by hand.', link: 'replay', label: 'What-if' },
    steps: [
      { seconds: 4, caption: 'Instead of choosing a cache window, you pick Auto.', press: 'auto', shows: { ...auto, mode: '5 min', status: status('waiting', '96K tokens', { left: 4 * MINUTE }) } },
      { seconds: 4, caption: 'The agent looks at how long you usually step away.', shows: { ...auto, mode: 'Auto', lines: [READS], status: status('working', '96K tokens') } },
      { seconds: 4, caption: 'It plans a different choice for each part of your day.', shows: { ...auto, mode: 'Auto', lines: [READS], rows: AUTO_ROWS, status: status('waiting', '96K tokens', { left: 55 * MINUTE }) } },
      { seconds: 4, caption: 'You never touch the setting again.', shows: { ...auto, mode: 'Auto', lines: [READS, note('12% less re-reading, with nothing to set.')], rows: AUTO_ROWS, status: status('waiting', '96K tokens', { left: 54 * MINUTE }) } },
    ],
  },
  {
    id: 'clean-history',
    title: 'Ping-free history',
    today: { text: 'A ping sent today would stay in the conversation for good.', link: 'replay', label: 'What-if' },
    steps: [
      { seconds: 4, caption: 'Pings kept the cache alive while you were away.', shows: { ...clean, lines: [...TESTS, ...PINGS], status: status('waiting', '88K tokens', { left: 3 * MINUTE }) } },
      { seconds: 3, caption: 'You come back and start typing.', shows: { ...clean, lines: [...TESTS, ...PINGS], draft: 'Now update the docs.', status: status('waiting', '88K tokens', { left: 3 * MINUTE }) } },
      { seconds: 4, caption: 'You send it, and the pings fold away.', shows: { ...clean, lines: SENT, status: status('working', '88K tokens') } },
      { seconds: 5, caption: 'Your conversation reads as if they were never sent.', shows: { ...clean, lines: [...SENT, note('Pings kept the cache alive and never enter your history. The cached part still matches.')], status: status('working', '88K tokens') } },
    ],
  },
  {
    id: 'thinner',
    title: 'Thinner',
    today: { text: 'A late return re-reads the whole conversation, old test output included.', link: 'continue', label: 'Continue' },
    steps: [
      { seconds: 4, caption: 'You stop replying, and the 1-hour cache of a long conversation counts down.', countdown: [60 * MINUTE, 5 * MINUTE], shows: { ...thinner, lines: WORK, status: status('waiting', '160K tokens') } },
      { seconds: 4, caption: 'With 5 minutes left, a cheap model rewrites the bulky old parts.', shows: { ...thinner, lines: [...WORK, ...THINNED], status: status('waiting', '160K tokens', { left: 5 * MINUTE }) } },
      { seconds: 4, caption: 'A reply now still uses the full conversation.', shows: { ...thinner, lines: [...WORK, ...THINNED, note('Small chats are left alone: there is too little to save.')], status: status('waiting', '160K tokens', { left: 4 * MINUTE }) } },
      { seconds: 3, caption: 'Once the cache runs out, the thin copy replaces the full conversation.', shows: { ...thinner, lines: [...WORK, THIN_READY], status: status('cold', '80K tokens') } },
      { seconds: 4, caption: 'You come back, and only the thin copy is read.', shows: { ...thinner, lines: [...WORK, you('Back. Carry on.'), note('~$0.64 instead of ~$1.28')], status: status('waiting', '80K tokens', { left: 60 * MINUTE }) } },
    ],
  },
  {
    id: 'break-preview',
    title: 'Break preview',
    today: { text: 'cachewise names what broke a cache only after it happens.', link: 'sessions', label: 'All sessions' },
    steps: [
      { seconds: 4, caption: 'You ask for a new tool. Nothing is sent yet.', shows: { ...preview, draft: ADD_TOOL, status: status('waiting', '160K tokens', { left: 4 * MINUTE }) } },
      { seconds: 5, caption: 'Before the tool is added, the agent shows the extra cost.', shows: { ...preview, draft: ADD_TOOL, popup: BREAK_POPUP, status: status('waiting', '160K tokens', { left: 4 * MINUTE }) } },
      { seconds: 4, caption: 'Waiting for the cache to run out costs the same: it is lost then too.', press: 'not-now', shows: { ...preview, draft: ADD_TOOL, popup: BREAK_POPUP, status: status('waiting', '160K tokens', { left: 4 * MINUTE }) } },
      { seconds: 4, caption: 'You add the tool in a new chat instead.', shows: { ...preview, lines: [...WORK, note('You added the tool in a new chat. This one keeps its cache.')], status: status('waiting', '160K tokens', { left: 3 * MINUTE }) } },
    ],
  },
  {
    id: 'cache-budget',
    title: 'Cache budget',
    today: { text: 'Nothing limits this today. What-if shows what was left behind.', link: 'replay', label: 'Cache left behind' },
    steps: [
      { seconds: 4, caption: 'Three chats all want to stay warm.', shows: { ...budgeted, caches: WANTED, status: status('waiting', '320K tokens', { left: 40 * MINUTE }) } },
      { seconds: 4, caption: 'The budget is one number for all your chats.', shows: { ...budgeted, caches: WANTED, budget: { label: 'Cache budget: 690K wanted, 500K allowed', fill: 1 }, status: status('waiting', '320K tokens', { left: 40 * MINUTE }) } },
      { seconds: 5, caption: 'The agent keeps the chats you usually go back to.', shows: { ...budgeted, caches: KEPT, budget: HELD, status: status('waiting', '320K tokens', { left: 39 * MINUTE }) } },
      { seconds: 4, caption: 'You set one number, and the agent chooses.', shows: { ...budgeted, caches: KEPT, budget: HELD, status: status('waiting', '320K tokens', { left: 39 * MINUTE, note: '~$0.10 for each round of pings' }) } },
    ],
  },
];

export interface Step {
  caption: string;
  /** Milliseconds into its scene. */
  start: number;
  end: number;
}

export interface Scene {
  id: SceneId;
  title: string;
  today: ScriptScene['today'];
  steps: Step[];
  /** Milliseconds into the run of all scenes, and the scene's own length. */
  start: number;
  length: number;
}

const msOf = (steps: readonly ScriptStep[]): number => steps.reduce((sum, step) => sum + step.seconds * SECOND, 0);

export const SCENES: readonly Scene[] = SCRIPT.map(({ id, title, today, steps }, i) => ({
  id,
  title,
  today,
  start: SCRIPT.slice(0, i).reduce((sum, scene) => sum + msOf(scene.steps), 0),
  length: msOf(steps),
  steps: steps.map((step, k) => {
    const start = msOf(steps.slice(0, k));
    return { caption: step.caption, start, end: start + step.seconds * SECOND };
  }),
}));

export const SCENE_IDS: readonly SceneId[] = SCENES.map(({ id }) => id);
export const TOTAL_MS = SCENES.reduce((sum, scene) => sum + scene.length, 0);

/** Each step's last moment in the run of all scenes: the picture it stands on when nothing plays. */
export const STILLS: readonly number[] = SCENES.flatMap((scene) => scene.steps.map((step) => scene.start + step.end - 1));

export const sceneIndex = (id: SceneId): number => SCENE_IDS.indexOf(id);

const sceneOf = (id: SceneId): Scene => {
  const scene = SCENES[sceneIndex(id)];
  if (!scene) throw new Error(`no scene ${id}`);
  return scene;
};

/** The scene a moment of the run belongs to, and how far into it that moment is. */
export function momentAt(ms: number): { scene: Scene; elapsed: number } {
  const scene = SCENES.findLast((s) => s.start <= ms) ?? sceneOf('save');
  return { scene, elapsed: Math.min(ms - scene.start, scene.length) };
}

/** The step a moment belongs to: from its first moment up to, and not including, the next one's. */
export const stepIndexAt = (id: SceneId, elapsed: number): number => Math.max(0, sceneOf(id).steps.findLastIndex((step) => step.start <= elapsed));

/** The whole stage at a moment of a scene. It depends on the two alone, so any route to a moment draws the same stage. */
export function stageAt(id: SceneId, elapsed: number): Stage {
  const index = stepIndexAt(id, elapsed);
  const script = SCRIPT[sceneIndex(id)]?.steps[index];
  const step = sceneOf(id).steps[index];
  if (!script || !step) throw new Error(`no step ${index} in scene ${id}`);
  const share = Math.min(1, Math.max(0, (elapsed - step.start) / (step.end - step.start)));
  const runs = ([from, to]: [number, number]): number => Math.round(from + (to - from) * share);
  const left = script.countdown ? runs(script.countdown) : script.shows.status.left;
  // The quota is full by three quarters of its step, so the full bar and its line are on screen before the step ends.
  const quota = script.quota ? Math.min(script.quota[1], runs([script.quota[0], script.quota[0] + (script.quota[1] - script.quota[0]) / PRESS_AT])) : script.shows.quota;
  const pointer = script.press ? { target: script.press, reach: Math.min(1, share / REACH_BY), isPressed: share >= PRESS_AT } : null;
  return {
    ...script.shows,
    lines: script.whenFull && quota === 100 ? [...script.shows.lines, script.whenFull] : script.shows.lines,
    // The mode selector answers the press itself; every other button's result is the next step.
    mode: pointer?.target === 'auto' && pointer.isPressed ? 'Auto' : script.shows.mode,
    quota,
    status: { ...script.shows.status, left, countdown: left === null ? null : formatCountdown(left) },
    pointer,
  };
}
