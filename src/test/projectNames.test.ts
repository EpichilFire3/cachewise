import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import type { SessionsResponse } from '../server/app';
import { LiveCard } from '../ui/components/LiveCard';
import { Shell } from '../ui/Shell';
import { getJson, HOUR, humanPrompt, jsonl, loadFixture, removeTempDirs, SEC, T0, type Files, type Loaded } from './jsonl';
import { ctxAt, liveReq, textOf, WAKE_1H } from './liveFixtures';
import { withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { detailMarkup, hovers, popovers as popoverTexts, renderSeeded, sessionsMarkup } from './screens';
import { liveResponse } from './shellFixtures';

// Ticket #50, Behaviour 11: a project is one log folder; its working folder is the `cwd` whose encoded form
// equals the log folder's name, else the first recorded `cwd` of its latest session; a session whose log
// records no `cwd` takes its project's name from the other sessions of its log folder; the name is the last
// folder, with the folder above it when two projects share it, and when three or more still share a name each
// adds one more parent folder at a time until every name is distinct. The full path is in no tooltip (spec
// ui-declutter Behaviour 6, ticket #93). The encoded log folder name is shown nowhere. Failure 32: no session records a `cwd`:
// "folder not recorded". Behaviour 12: no session id in visible text. Log folders here are named as Claude Code
// names them, every "/" a "-" (ledger Ruling: the paths hold only letters and "/" where the encoding matters).

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const NOW = T0 + 5 * MIN;

const WORK = '/home/a/work/app';
const OSS = '/home/a/oss/app';
const JSONRAG = '/home/a/jsonrag';

const inFolder = (line: string, cwd: string | null): string => (cwd === null ? line : withOrigin(line, { cwd }));

/** A turn ending at `at`: a typed prompt recording `first`, then a request recording `second` (`first` again by default); null records no cwd. */
function turn(at: number, first: string | null, second: string | null = first): string {
  return jsonl(inFolder(humanPrompt(at - SEC), first), inFolder(liveReq(`msg_${at}`, at, WAKE_1H, 'end_turn'), second));
}

/** The spec's example: three projects, each one untitled session. */
const THREE_PROJECTS: Files = {
  '-home-a-work-app/sess-work.jsonl': turn(T0, WORK),
  '-home-a-oss-app/sess-oss.jsonl': turn(T0 + MIN, OSS),
  '-home-a-jsonrag/sess-json.jsonl': turn(T0 + 2 * MIN, JSONRAG),
};

const IDS = ['sess-work', 'sess-oss', 'sess-json'];
const FOLDERS = ['-home-a-work-app', '-home-a-oss-app', '-home-a-jsonrag'];

interface Named {
  id: string;
  project: string;
  projectPath: string | null;
}

/** What GET /api/sessions serves for each session, by session id. */
async function projectsOf(files: Files): Promise<Named[]> {
  const loaded = await loadFixture(files);
  const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');
  return [...body.sessions].sort((a, b) => a.id.localeCompare(b.id)).map((s) => ({ id: s.id, project: s.project, projectPath: s.projectPath }));
}

describe('project names on GET /api/sessions', () => {
  it('serves the project names work/app, oss/app and jsonrag', async () => {
    const named = await projectsOf(THREE_PROJECTS);

    expect(named.map((s) => ({ id: s.id, project: s.project }))).toEqual([
      { id: 'sess-json', project: 'jsonrag' },
      { id: 'sess-oss', project: 'oss/app' },
      { id: 'sess-work', project: 'work/app' },
    ]);
  });

  it("serves each project's full working folder as its project path", async () => {
    const named = await projectsOf(THREE_PROJECTS);

    expect(named.map((s) => ({ id: s.id, projectPath: s.projectPath }))).toEqual([
      { id: 'sess-json', projectPath: JSONRAG },
      { id: 'sess-oss', projectPath: OSS },
      { id: 'sess-work', projectPath: WORK },
    ]);
  });

  // Failure 32.
  it('serves folder not recorded and no project path when no session of the log folder records a cwd', async () => {
    const named = await projectsOf({ '-home-u-unrecorded/sess-none.jsonl': turn(T0, null) });

    expect(named).toEqual([{ id: 'sess-none', project: 'folder not recorded', projectPath: null }]);
  });
});

describe('working folder and name rules', () => {
  const rows: { name: string; files: Files; expected: Named[] }[] = [
    {
      name: "the cwd that encodes to the log folder name, over the latest session's first cwd",
      files: { '-home-a-proj/sess-old.jsonl': turn(T0, '/home/a/proj'), '-home-a-proj/sess-new.jsonl': turn(T0 + HOUR, '/home/a/proj/pkg') },
      expected: [
        { id: 'sess-new', project: 'proj', projectPath: '/home/a/proj' },
        { id: 'sess-old', project: 'proj', projectPath: '/home/a/proj' },
      ],
    },
    {
      name: 'the first cwd of the latest session when no cwd encodes to the log folder name',
      files: { 'proj-x/sess-old.jsonl': turn(T0, '/home/a/old'), 'proj-x/sess-new.jsonl': turn(T0 + HOUR, '/home/a/new', '/home/a/newer') },
      expected: [
        { id: 'sess-new', project: 'new', projectPath: '/home/a/new' },
        { id: 'sess-old', project: 'new', projectPath: '/home/a/new' },
      ],
    },
    {
      name: 'a session whose log records no cwd, beside a session that records one',
      files: { '-home-a-jsonrag/sess-a.jsonl': turn(T0, JSONRAG), '-home-a-jsonrag/sess-b.jsonl': turn(T0 + HOUR, null) },
      expected: [
        { id: 'sess-a', project: 'jsonrag', projectPath: JSONRAG },
        { id: 'sess-b', project: 'jsonrag', projectPath: JSONRAG },
      ],
    },
    {
      name: 'one project alone',
      files: { '-home-a-work-app/sess-work.jsonl': turn(T0, WORK) },
      expected: [{ id: 'sess-work', project: 'app', projectPath: WORK }],
    },
    {
      name: 'three projects sharing the last two folders',
      files: {
        '-home-a-x-web-app/sess-x.jsonl': turn(T0, '/home/a/x/web/app'),
        '-home-a-y-web-app/sess-y.jsonl': turn(T0, '/home/a/y/web/app'),
        '-home-a-z-web-app/sess-z.jsonl': turn(T0, '/home/a/z/web/app'),
      },
      expected: [
        { id: 'sess-x', project: 'x/web/app', projectPath: '/home/a/x/web/app' },
        { id: 'sess-y', project: 'y/web/app', projectPath: '/home/a/y/web/app' },
        { id: 'sess-z', project: 'z/web/app', projectPath: '/home/a/z/web/app' },
      ],
    },
    {
      // Ledger Ruling: only the projects that still share a name add a folder.
      name: 'three projects sharing a last folder, one of them distinct after one parent folder',
      files: {
        '-home-a-x-web-app/sess-x.jsonl': turn(T0, '/home/a/x/web/app'),
        '-home-a-y-web-app/sess-y.jsonl': turn(T0, '/home/a/y/web/app'),
        '-home-a-z-app/sess-z.jsonl': turn(T0, '/home/a/z/app'),
      },
      expected: [
        { id: 'sess-x', project: 'x/web/app', projectPath: '/home/a/x/web/app' },
        { id: 'sess-y', project: 'y/web/app', projectPath: '/home/a/y/web/app' },
        { id: 'sess-z', project: 'z/app', projectPath: '/home/a/z/app' },
      ],
    },
    {
      name: 'a last folder holding a space and an accent',
      files: { 'proj-s/sess-s.jsonl': turn(T0, '/home/a/mon café') },
      expected: [{ id: 'sess-s', project: 'mon café', projectPath: '/home/a/mon café' }],
    },
  ];

  it.each(rows)('names every session of $name', async ({ files, expected }) => {
    expect(await projectsOf(files)).toEqual(expected);
  });
});

/** The Live cards of every session of the fixture, each written a minute before NOW. */
function liveCards(loaded: Loaded): Card[] {
  const activity = Object.fromEntries(loaded.history.sessions.map((s) => [s.id, NOW - MIN]));
  return buildLiveCards(loaded.history.sessions, activity, ctxAt(NOW));
}

function cardsMarkup(loaded: Loaded): string {
  return liveCards(loaded)
    .map((card) => renderSeeded([], createElement(LiveCard, { card }), NOW))
    .join('');
}

/** The shell on the Replay route, which draws no session itself: the rail's Live now group holds the sessions. */
function railMarkup(loaded: Loaded): string {
  return renderSeeded([[['live'], liveResponse(liveCards(loaded))]], createElement(Shell, { route: { name: 'replay' } }), NOW);
}

interface NamedScreen {
  screen: string;
  markup: (loaded: Loaded) => Promise<string>;
  names: string[];
  /** The resume command the screen's Reopen holds, the one place for the id (spec L1 Behaviour 42). */
  command?: string;
}

// A session's page has Reopen in its header (spec ui-declutter-and-cache-actions Behaviour 51).
const screens: NamedScreen[] = [
  { screen: 'Sessions', markup: (loaded) => sessionsMarkup(loaded, NOW), names: ['work/app', 'oss/app', 'jsonrag'] },
  { screen: 'the session page', markup: (loaded) => detailMarkup(loaded, 'sess-oss', NOW), names: ['oss/app'], command: 'claude --resume sess-oss' },
  { screen: 'the Live cards', markup: (loaded) => Promise.resolve(cardsMarkup(loaded)), names: ['work/app', 'oss/app', 'jsonrag'] },
  { screen: 'the rail', markup: (loaded) => Promise.resolve(railMarkup(loaded)), names: ['work/app', 'oss/app', 'jsonrag'] },
];

/** The markup without the code elements that hold a resume command. */
function withoutResumeCommands(markup: string): string {
  return markup.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/g, (block) => (textOf(block).includes('resume') ? ' ' : block));
}

describe('project names on the screens', () => {
  it.each(screens)('shows the project names $names on $screen', async ({ markup, names }) => {
    const loaded = await loadFixture(THREE_PROJECTS);

    const text = textOf(await markup(loaded));

    expect(names.filter((name) => !text.includes(name))).toEqual([]);
  });

  it.each(screens)('never shows a log folder name on $screen', async ({ markup }) => {
    const loaded = await loadFixture(THREE_PROJECTS);

    const drawn = await markup(loaded);

    expect(FOLDERS.filter((folder) => drawn.includes(folder))).toEqual([]);
  });

  // Behaviour 12: the id stays in the session's URL, and in the resume command where the screen has Reopen. Tags are taken
  // out with no space left, so a command drawn in several elements reads whole. Behaviour 38 and 42 (ticket #98) put Reopen
  // on a Live card, and under Terminal its code block holds the resume command, which names the session by its id; the id is
  // nowhere else on the card.
  it.each(screens)('shows no session id in the text or hovers of $screen, but for its resume command', async ({ screen, markup, command }) => {
    const loaded = await loadFixture(THREE_PROJECTS);

    const whole = await markup(loaded);
    const drawn = screen === 'the Live cards' ? withoutResumeCommands(whole) : whole;

    const text = drawn.replace(/<[^>]*>/g, '');
    const seen = [...(command === undefined ? [text] : text.split(command)), ...hovers(drawn)].join(' ').toLowerCase();
    expect(IDS.filter((id) => seen.includes(id))).toEqual([]);
  });

  const popovers: { screen: string; markup: (loaded: Loaded) => Promise<string> }[] = [
    { screen: 'the session page', markup: (loaded) => detailMarkup(loaded, 'sess-work', NOW) },
    { screen: 'the Live cards', markup: (loaded) => Promise.resolve(cardsMarkup(loaded)) },
  ];

  // Spec ui-declutter Behaviour 6 (ticket #93): a tooltip exists only on a rounded figure, so a project name opens none.
  it.each(popovers)('holds the full working folder /home/a/work/app in no tooltip on $screen', async ({ markup }) => {
    const loaded = await loadFixture(THREE_PROJECTS);

    const tips = popoverTexts(await markup(loaded));

    expect({ any: tips.length > 0, folders: tips.filter((tip) => tip.includes(WORK)) }).toEqual({ any: true, folders: [] });
  });
});
