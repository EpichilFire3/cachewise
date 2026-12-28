import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveSnapshot } from '../server/live';
import type { LiveResponse } from '../server/liveRoutes';
import { Live } from '../ui/screens/Live';
import { assistant, SEC, toolResult } from './jsonl';
import { appendLines, closeRigs, deadline, LIVE_NOW, openEvents, sessionDirs, startRig, textOf, workingLines } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';

// Ticket #43 criterion 6 (spec Behaviour 19): the exposure figures update in open tabs with the rest of
// the live state, with no reload. The live state reaches a tab as the `live` event of GET
// /api/live/events and Live reads it through the live query (Ruling 6). The clock is frozen at LIVE_NOW
// and runs on, as liveServer.test.ts does; timers stay real for the watcher.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

const SNIPPET = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] } });
const SNIPPET_POWERSHELL = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true', shell: 'powershell' }] }] } });

const STATUS_LINE_SNIPPET = JSON.stringify({ statusLine: { type: 'command', command: 'true' } });

const REPLY_AT = LIVE_NOW + SEC;

const isReply = (data: string): boolean => (JSON.parse(data) as LiveSnapshot).cards[0]?.lastTs === REPLY_AT;

describe('Exposure over the event stream', () => {
  // The first request wrote 100,000 tokens; the reply reads them and writes 50,000 more: N = 150,000.
  it("shows the new last request's tokens on the Live line from the pushed live event", async () => {
    const last = LIVE_NOW - 2 * MIN;
    const rig = await startRig(await sessionDirs(last, ...workingLines(last)));
    const events = await openEvents(rig.app);

    await appendLines(
      rig,
      LIVE_NOW,
      toolResult(LIVE_NOW, 'toolu_1'),
      assistant({ id: 'msg_reply', at: REPLY_AT, stop: 'end_turn', usage: { read: 100_000, write1h: 50_000 } }),
    );
    const pushed = await deadline(5_000, events.next((e) => e.event === 'live' && isReply(e.data)), 'the live event after the reply');

    const response: LiveResponse = { ...(JSON.parse(pushed.data) as LiveSnapshot), hookSnippet: SNIPPET,
      hookSnippetPowerShell: SNIPPET_POWERSHELL,
      statusLineSnippet: STATUS_LINE_SNIPPET,
    };
    // The line as read before any popover opens (Behaviour 16, ticket #49): a figure's working is in a popover.
    const text = textOf(withoutPopovers(renderSeeded([[['live'], response]], createElement(Live), REPLY_AT + SEC))).replace(/\s+([,:])/g, '$1');
    // Spec e2-tokens-first Behaviour 10, then the count of warm sessions, the figure in the format of spec ui-declutter
    // Behaviour 2 (ticket #93). The fixture's model has no price; what follows "no price" in the brackets is not quoted.
    expect({
      line: /exposure: a tools or plugin change now would rewrite 150k tokens \(no price[^()$]*\)/.test(text),
      warm: /(?<![\d,.])1 warm session/.test(text),
    }).toEqual({ line: true, warm: true });
  }, 15_000);
});
