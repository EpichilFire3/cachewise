import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards } from '../core/live';
import { LiveCard } from '../ui/components/LiveCard';
import { cannotStart } from './fakePowerShell';
import { humanPrompt, jsonl, loadFixture, onlyId, readTree, SEC, T0, tempDir, type Loaded } from './jsonl';
import { closeRigs, ctxAt, LIVE_NOW, liveReq, textOf, WAKE_1H, waitingLines5m, type LiveRig } from './liveFixtures';
import { dueRig, END, firedRecord } from './notifyRig';
import { HELPER, installExtension, withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { detailMarkup, popovers, renderSeeded, sessionsMarkup } from './screens';

// Ticket #50, Behaviour 11 and Failure 32: a project is named from the working folder (`cwd`) its log records;
// the encoded log folder name is shown nowhere, and still appears nowhere when no session records a `cwd`.
// Ticket #28's constraint that the hook log keeps no session folder still stands; its parse-cache half is
// superseded by ticket #50's data flow (the parse cache keeps each log's `cwd`), and its interface half by
// Behaviour 11 (the working folder's last folder is the project name, its full path the popover).

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await closeRigs();
});

const MARKER = 'private-folder-qx7';

/** The app after the notify of a session in the marked folder has fired. */
async function firedRig(): Promise<LiveRig> {
  const userHome = await tempDir();
  await installExtension(userHome, HELPER);
  vi.stubEnv('HOME', userHome);
  const lines = waitingLines5m(END).map((line) => withOrigin(line, { cwd: `/home/u/${MARKER}`, entrypoint: 'claude-vscode' }));
  const rig = await dueRig('windows', cannotStart, lines);
  await firedRecord(rig);
  return rig;
}

describe('hook log', () => {
  it('keeps no session folder in the hook log after a fired notify', async () => {
    const rig = await firedRig();

    const files = await readTree(rig.homeDir);

    const log = files['hook-log.jsonl'];
    expect({ fired: log?.includes('"fired"') === true, folder: log?.includes(MARKER) === true }).toEqual({ fired: true, folder: false });
  }, 30_000);
});

// The log folder is the encoded form of the working folder, as Claude Code names it: every "/" a "-".
const WORKING_FOLDER = '/home/u/private-folder-qx7';
const ENCODED = '-home-u-private-folder-qx7';
/** A log folder no recorded `cwd` names, for a session whose log records none. */
const UNRECORDED = '-home-u-unrecorded-folder-qx7';

const NOW = T0 + 2 * MIN;

function sessionLines(cwd: string | null): string {
  const lines = [humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')];
  return jsonl(...(cwd === null ? lines : lines.map((line) => withOrigin(line, { cwd }))));
}

/** The Live card of the only session of the fixture, as the Live screen draws it. */
function liveCardMarkup(loaded: Loaded): string {
  const cards = buildLiveCards(loaded.history.sessions, { [onlyId(loaded)]: NOW - MIN }, ctxAt(NOW));
  const card = cards[0];
  if (card === undefined) throw new Error('the fixture session is not live');
  return renderSeeded([], createElement(LiveCard, { card }), NOW);
}

const screens: { screen: string; markup: (loaded: Loaded) => Promise<string> }[] = [
  { screen: 'Sessions', markup: (loaded) => sessionsMarkup(loaded, NOW) },
  { screen: 'the session page', markup: (loaded) => detailMarkup(loaded, onlyId(loaded), NOW) },
  { screen: 'the Live card', markup: (loaded) => Promise.resolve(liveCardMarkup(loaded)) },
];

describe('encoded log folder name', () => {
  // Behaviour 11: the project name is the working folder's last folder; the encoded log folder name is shown nowhere.
  it.each(screens)('shows the project private-folder-qx7 and never the log folder name on $screen', async ({ markup }) => {
    const loaded = await loadFixture({ [`${ENCODED}/sess-priv.jsonl`]: sessionLines(WORKING_FOLDER) });

    const drawn = await markup(loaded);

    expect({ project: textOf(drawn).includes(MARKER), folder: drawn.includes(ENCODED) }).toEqual({ project: true, folder: false });
  });

  // Failure 32: no session records a `cwd`; the name reads "folder not recorded" and the folder name still appears nowhere.
  it.each(screens)('shows folder not recorded and never the log folder name on $screen when the log records no cwd', async ({ markup }) => {
    const loaded = await loadFixture({ [`${UNRECORDED}/sess-priv.jsonl`]: sessionLines(null) });

    const drawn = await markup(loaded);

    expect({ project: textOf(drawn).includes('folder not recorded'), folder: drawn.includes(UNRECORDED) }).toEqual({ project: true, folder: false });
  });

  // Failure 32: the popover says the log records no working folder (Behaviour 16: in Regular a full path and an explanation open in a popover).
  it('says in the project hover on Sessions that the log records no working folder', async () => {
    const loaded = await loadFixture({ [`${UNRECORDED}/sess-priv.jsonl`]: sessionLines(null) });

    const tips = popovers(await sessionsMarkup(loaded, NOW));

    expect(tips.some((tip) => tip.includes('the log records no working folder'))).toBe(true);
  });

  // Behaviour 11: the full path is in the project name's popover.
  it('shows the full working folder in a hover on Sessions', async () => {
    const loaded = await loadFixture({ [`${ENCODED}/sess-priv.jsonl`]: sessionLines(WORKING_FOLDER) });

    const tips = popovers(await sessionsMarkup(loaded, NOW));

    expect(tips.some((tip) => tip.includes(WORKING_FOLDER))).toBe(true);
  });
});
