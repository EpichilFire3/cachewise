import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assistant,
  detailPath,
  HOUR,
  humanPrompt,
  jsonl,
  loadFixture,
  PRIVATE,
  readTree,
  removeTempDirs,
  SEC,
  T0,
  toolResult,
  toolUse,
  type Loaded,
} from './jsonl';
import { detailMarkup, sessionsMarkup } from './screens';
import { aiTitle, customTitle, metaJson, runPaths } from './titles';

// Spec Addendum 2 Technical constraints and Verification: the only text taken from transcript content
// is session titles and a subagent run's description and agent type; prompts, replies, tool input and
// output stay out of the UI, the API and the parse cache. PRIVATE sits in every other text field,
// including a metadata field that is neither description nor agent type.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const SESSION_ID = 'c0ffee12-private';
const paths = runPaths('proj-a', SESSION_ID, 'agent-5b1d20');

const withTitlesAndText = {
  [paths.session]: jsonl(
    aiTitle('Context and compaction settings', SESSION_ID),
    humanPrompt(T0, PRIVATE),
    assistant({
      id: 'msg_1',
      at: T0 + SEC,
      stop: 'tool_use',
      content: [{ type: 'text', text: PRIVATE }, toolUse('toolu_1', 'Bash', { command: PRIVATE })],
    }),
    toolResult(T0 + 2 * SEC, 'toolu_1', PRIVATE),
    assistant({ id: 'msg_2', at: T0 + 3 * SEC, stop: 'end_turn', content: [{ type: 'text', text: PRIVATE }] }),
    customTitle('Compaction study', SESSION_ID),
  ),
  [paths.run]: jsonl(
    humanPrompt(T0 + 4 * SEC, PRIVATE),
    assistant({ id: 'msg_a1', at: T0 + 5 * SEC, stop: 'end_turn', content: [{ type: 'text', text: PRIVATE }] }),
  ),
  [paths.meta]: metaJson({ description: 'Decide repo name', agentType: 'general-purpose', prompt: PRIVATE }),
};

function onlyId(loaded: Loaded): string {
  const found = loaded.history.sessions[0];
  if (found === undefined) throw new Error('the fixture has no session');
  return found.id;
}

describe('no transcript text beyond titles', () => {
  const routes: { route: string; path: (id: string) => string }[] = [
    { route: 'GET /api/sessions', path: () => '/api/sessions' },
    { route: 'GET /api/sessions/:id', path: (id) => detailPath(id) },
    { route: 'GET /api/settings', path: () => '/api/settings' },
  ];

  it.each(routes)('serves no transcript text from $route', async ({ path }) => {
    const loaded = await loadFixture(withTitlesAndText);

    const response = await loaded.app.request(path(onlyId(loaded)));

    expect(await response.text()).not.toContain(PRIVATE);
  });

  it('keeps no transcript text in the parse cache', async () => {
    const loaded = await loadFixture(withTitlesAndText);

    const homeFiles = await readTree(loaded.homeDir);

    expect(Object.values(homeFiles).join('\n')).not.toContain(PRIVATE);
  });

  const screens: { screen: string; markup: (loaded: Loaded) => Promise<string> }[] = [
    { screen: 'Sessions', markup: (loaded) => sessionsMarkup(loaded, T0 + HOUR) },
    { screen: 'Session detail', markup: (loaded) => detailMarkup(loaded, onlyId(loaded), T0 + HOUR) },
  ];

  it.each(screens)('shows no transcript text on $screen', async ({ markup }) => {
    const loaded = await loadFixture(withTitlesAndText);

    expect(await markup(loaded)).not.toContain(PRIVATE);
  });
});
