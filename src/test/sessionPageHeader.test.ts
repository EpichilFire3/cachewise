import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueResponse, SessionDetailResponse, SessionsResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { assistant, detailPath, getJson, HOUR, humanPrompt, jsonl, loadFixture, removeTempDirs, SEC, T0 } from './jsonl';
import { renderSeeded } from './screens';
import { topText } from './sessionPageRig';
import { customTitle } from './titles';

// The top of a session's page: spec ui-declutter-and-cache-actions Behaviour 51, its breadcrumb "All sessions / <name>"
// and the Reopen of its header. The breadcrumb's address is in themeLayout.test.ts, the labelled values of the header and
// the lead in sessionDetailCosts.test.ts and sessionSentence.test.ts.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const ID = 'sess-lens';

/** The page of a session that ran in no known client, so the client choice starts at Terminal (spec L1 Behaviour 43). */
async function pageMarkup(): Promise<string> {
  const { app } = await loadFixture({
    [`proj-a/${ID}.jsonl`]: jsonl(customTitle('Lens study', ID), humanPrompt(T0 - SEC), assistant({ id: 'msg_1', at: T0, stop: 'end_turn', usage: { write1h: 100_000 } })),
  });
  return renderSeeded(
    [
      [['sessions'], await getJson<SessionsResponse>(app, '/api/sessions')],
      [['sessions', ID], await getJson<SessionDetailResponse>(app, detailPath(ID))],
      [['continue'], await getJson<ContinueResponse>(app, '/api/continue')],
    ],
    createElement(SessionDetail, { id: ID }),
    T0 + 2 * HOUR,
  );
}

describe("the top of a session's page", () => {
  it('has the breadcrumb All sessions / <name>', async () => {
    expect(topText(await pageMarkup())).toMatch(/\ball sessions ?\/ ?lens study\b/);
  });

  // The strip's marks are the elements with data-tip, so what stands before the first is the breadcrumb, the header and the
  // lead. Tags are taken out with no space left, so a command drawn in several elements reads whole.
  it('has Reopen, with the resume command under the choice Terminal', async () => {
    const markup = await pageMarkup();

    const mark = markup.search(/\sdata-tip="/);
    expect({ strip: mark > 0, command: markup.slice(0, mark).replace(/<[^>]*>/g, '').includes(`claude --resume ${ID}`) }).toEqual({ strip: true, command: true });
  });
});
