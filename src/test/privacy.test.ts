import { afterEach, describe, expect, it } from 'vitest';
import {
  assistant,
  detailPath,
  humanPrompt,
  jsonl,
  loadFixture,
  PRIVATE,
  readTree,
  removeTempDirs,
  SEC,
  T0,
  taskNotification,
  toolResult,
  toolUse,
  user,
} from './jsonl';

afterEach(removeTempDirs);

// Spec Behaviour 3 and P8: numbers only, never transcript text. PRIVATE sits in every text field.
const withText = {
  'proj-a/sess-1.jsonl': jsonl(
    humanPrompt(T0, PRIVATE),
    assistant({
      id: 'msg_1',
      at: T0 + 1 * SEC,
      stop: 'tool_use',
      content: [{ type: 'text', text: PRIVATE }, toolUse('toolu_1', 'Bash', { command: PRIVATE, run_in_background: true })],
    }),
    toolResult(T0 + 2 * SEC, 'toolu_1', PRIVATE),
    assistant({ id: 'msg_2', at: T0 + 3 * SEC, stop: 'end_turn', content: [{ type: 'text', text: PRIVATE }] }),
    taskNotification(T0 + 60 * SEC, 'toolu_1', PRIVATE),
    assistant({ id: 'msg_3', at: T0 + 61 * SEC, stop: 'end_turn', content: [{ type: 'text', text: PRIVATE }] }),
    user({ at: T0 + 90 * SEC, content: PRIVATE, origin: 'peer' }),
    humanPrompt(T0 + 120 * SEC, PRIVATE),
  ),
  'proj-a/sess-1/subagents/agent-a1.jsonl': jsonl(
    user({ at: T0 + 4 * SEC, content: PRIVATE }),
    assistant({ id: 'msg_a1', at: T0 + 5 * SEC, stop: 'end_turn', content: [{ type: 'text', text: PRIVATE }] }),
  ),
};

describe('no transcript text', () => {
  const routes: { route: string; path: (id: string) => string }[] = [
    { route: 'GET /api/sessions', path: () => '/api/sessions' },
    { route: 'GET /api/sessions/:id', path: (id) => detailPath(id) },
    { route: 'GET /api/settings', path: () => '/api/settings' },
  ];

  it.each(routes)('serves no transcript text from $route', async ({ path }) => {
    const loaded = await loadFixture(withText);

    const response = await loaded.app.request(path(loaded.history.sessions[0]!.id));

    expect(await response.text()).not.toContain(PRIVATE);
  });

  it('keeps no transcript text in the parse cache', async () => {
    const loaded = await loadFixture(withText);

    const homeFiles = await readTree(loaded.homeDir);

    expect(Object.values(homeFiles).join('\n')).not.toContain(PRIVATE);
  });
});
