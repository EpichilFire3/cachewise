import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildNotice, type Notice } from '../core/live';
import { findAlertRewrites, type AlertRewrite } from '../core/rewrites';
import type { SessionView } from '../core/sessions';
import { alertText, noticeText } from '../core/wording';
import { showAlert, showNotice } from '../ui/lib/notify';
import { humanPrompt, MODEL, SEC, T0 } from './jsonl';
import { fakeNotification, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { recordedLines } from './requestRecords';
import { wideSession } from './wideCostFixtures';

// Spec e2-tokens-first Behaviour 3, 7 and 21: the words of a fired notify and of a rewrite alert. A notify is
// fired 10 minutes after a last request of 100,000 input-side tokens. model-w: $0.03 now, $0.60 after expiry;
// the wide price of wideCostFixtures.ts: $0.03 to $0.05 and $0.64 to $1.00. That Windows is sent the same words
// is asserted in windowsDelivery.test.ts and rewriteAlertChannels.test.ts.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0 + 10 * MIN);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

interface Words {
  title: string;
  body: string;
}

const linesOf = ({ title, body }: Words): string[] => `${title}\n${body}`.split('\n');

const pricedSession = (): SessionView => liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);

function noticeOf(view: SessionView): Notice {
  const notice = buildNotice(view, T0 + 10 * MIN);
  if (notice === null) throw new Error('the fixture session gives no notice');
  return notice;
}

/** A tools change a minute after a 1-hour write of 100,000 tokens, which writes them again: on model-w 100,000 x 3e-6 x (2 - 0.1) = 0.57. */
function alertOf(model: string): AlertRewrite {
  const usage = { write1h: 100_000 };
  const [alert] = findAlertRewrites([
    liveSession(
      recordedLines([
        { id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage, model },
        { id: 'msg_2', at: T0 + 65 * SEC, startAt: T0 + 60 * SEC, usage, model, shape: 'more tools' },
      ]),
    ),
  ]);
  if (alert === undefined) throw new Error('the fixture session gives no alert');
  return alert;
}

const NOTICE_LINE = 'wake now re-reads 100,000 tokens (about $0.03 at API prices), after expiry rewrites 100,000 tokens (about $0.60)';
const ALERT_LINE = 'rewrote 100,000 tokens (about $0.57 more at API prices)';

describe('notify text', () => {
  const rows: { what: string; view: () => SessionView; line: string }[] = [
    { what: 'a verified price', view: pricedSession, line: NOTICE_LINE },
    {
      what: 'an unverified price',
      view: () => wideSession('end_turn'),
      line: 'wake now re-reads 100,000 tokens (about $0.03 to $0.05 at API prices), after expiry rewrites 100,000 tokens (about $0.64 to $1.00)',
    },
  ];

  it.each(rows)('reads the wake costs of $what on a line of its own', ({ view, line }) => {
    expect(linesOf(noticeText(noticeOf(view())))).toContain(line);
  });
});

describe('rewrite alert text', () => {
  const rows: { what: string; model: string; line: string }[] = [
    { what: 'a priced model', model: 'model-w', line: ALERT_LINE },
    { what: 'a model with no price', model: MODEL, line: 'rewrote 100,000 tokens (no price for this model)' },
  ];

  it.each(rows)('reads the extra cost of $what on a line of its own', ({ model, line }) => {
    expect(linesOf(alertText(alertOf(model)))).toContain(line);
  });
});

describe('at API prices', () => {
  const rows: { what: string; words: () => Words }[] = [
    { what: 'a notify', words: () => noticeText(noticeOf(pricedSession())) },
    { what: 'a rewrite alert', words: () => alertText(alertOf('model-w')) },
  ];

  it.each(rows)('is said once in $what', ({ words }) => {
    expect(linesOf(words()).join('\n').split('at API prices').length - 1).toBe(1);
  });
});

describe('in the browser', () => {
  const rows: { what: string; show: () => boolean; line: string }[] = [
    { what: 'a notify', show: () => showNotice(noticeOf(pricedSession())), line: NOTICE_LINE },
    { what: 'a rewrite alert', show: () => showAlert({ sessionId: 'sess-1', ...alertText(alertOf('model-w')) }), line: ALERT_LINE },
  ];

  it.each(rows)('shows the words of $what', ({ show, line }) => {
    const shown = fakeNotification('granted');

    show();

    expect(shown.map(linesOf)).toEqual([expect.arrayContaining([line])]);
  });
});
