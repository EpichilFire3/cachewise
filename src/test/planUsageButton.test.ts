import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanUsage } from '../core/planUsage';
import { CheckPlanUsage } from '../ui/components/CheckPlanUsage';
import { Live } from '../ui/screens/Live';
import { norm } from './detailsRig';
import { elementsIn, type FakeElement, openPage } from './fakePage';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW as SHELL_NOW } from './shellFixtures';

// Ticket #46, spec Behaviour 42 and criteria 1 to 3 on the page, and Behaviour 40 of ticket #98: Live shows two labelled
// bars, "Session 42%, resets 17:00" and "All models 18%, resets Fri 09:00", under "Plan usage as of <HH:MM>" (spec
// ui-declutter Behaviour 4, ticket #93), until the person leaves the page; while
// a run is going the button reads "Checking plan usage..." with the elapsed seconds (ui-revision
// Behaviour 10, ticket #48) and is disabled. The suite has no browser: the
// button is mounted on the fake page of fakePage.ts and pressed as a person does; the browser's fetch, the
// external boundary, answers the press with a PlanUsage and refuses every other request. Timers are faked
// as minutesFieldRig.ts fakes them, so React Query's notices are delivered by advancing the clock. The
// clock is shown in UTC (TZ stubbed). Page text is the container's text, whitespace collapsed, lower case
// (ledger Ruling 5).

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

const closers: (() => void)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0)) close();
  await new Promise((resolve) => setImmediate(resolve));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** The answer's time: 14:05:09 on the 24-hour clock in UTC. */
const AT = Date.parse('2026-12-08T14:05:09.000Z');
const PRESSED = AT - 3_000;

const ANSWERED: PlanUsage = {
  ok: true,
  at: AT,
  lines: [
    { label: 'session', percent: 11, reset: 'Dec 16, 7:30pm (Asia/Kolkata)' },
    { label: 'all models', percent: 36, reset: 'Dec 18, 7:30pm (Asia/Kolkata)' },
    { label: 'Fable', percent: 0, reset: 'Dec 18, 7:30pm (Asia/Kolkata)' },
  ],
};

interface ButtonPage {
  /** Clicks the plan usage button, as Enter on a focused button does, and lets React draw. */
  press: () => Promise<void>;
  /** The page's text, whitespace collapsed, lower case. */
  shown: () => string;
  button: () => FakeElement;
  /** Takes the button off the page and puts a fresh one back, the query cache kept: the person left Live and came back. */
  leaveAndReturn: () => Promise<void>;
}

/** Lets React Query deliver its notices (on the faked timers) and React draw (in an immediate, left real). */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await vi.advanceTimersByTimeAsync(20);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function pathOf(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.pathname;
  if (input instanceof Request) return new URL(input.url).pathname;
  return '';
}

/** CheckPlanUsage on a fresh fake page; the server answers the press with `answer`, or never while it is 'held'. */
async function mountButton(answer: PlanUsage | 'held'): Promise<ButtonPage> {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: PRESSED });
  vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => {
    const path = pathOf(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (method !== 'POST' || !path.endsWith('/api/live/plan-usage')) return Promise.reject(new Error(`unhandled request: ${method} ${path}`));
    if (answer === 'held') return new Promise<Response>(() => undefined);
    return Promise.resolve(Response.json(answer));
  });
  const { page, createRoot, QueryClient, QueryClientProvider } = await openPage();
  const client = new QueryClient();
  const container = page.createElement('div');
  page.body.appendChild(container);
  const handle: unknown = container;
  const draw = () => {
    const root = createRoot(handle as HTMLElement);
    root.render(createElement(QueryClientProvider, { client }, createElement(CheckPlanUsage)));
    return root;
  };
  let root = draw();
  closers.push(() => {
    root.unmount();
    client.clear();
  });
  await settle();

  const button = (): FakeElement => {
    const found = elementsIn(container).find((element) => element.nodeName === 'BUTTON' && norm(element.textContent).includes('plan usage'));
    if (found === undefined) throw new Error('the page shows no plan usage button');
    return found;
  };
  return {
    press: async () => {
      const pressed = button();
      pressed.focus();
      pressed.fire('click');
      await settle();
    },
    shown: () => norm(container.textContent),
    button,
    leaveAndReturn: async () => {
      root.unmount();
      await settle();
      root = draw();
      await settle();
    },
  };
}

describe('Live', () => {
  it('shows a Plan usage button on Live', () => {
    const markup = renderSeeded([[['live'], liveResponse([])]], createElement(Live), SHELL_NOW);

    const buttons = [...markup.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((m) => textOf(m[1] ?? '').trim());
    expect(buttons.filter((text) => text.includes('plan usage'))).toHaveLength(1);
  });
});

describe('Check plan usage', () => {
  it("shows Plan usage as of the answer's time on the 24-hour clock", async () => {
    const page = await mountButton(ANSWERED);

    await page.press();

    expect(page.shown()).toMatch(/plan usage as of 14:05(?!:?\d)/);
  });

  // Behaviour 40 quotes "Session 42%, resets 17:00". How Claude Code's own reset text becomes that time is not said, so
  // what follows "resets" is not read. The page's text joins neighbouring elements with no space.
  const bars: { label: string; reading: RegExp }[] = [
    { label: 'Session', reading: /session\s*11%,\s*resets\s*\S/ },
    { label: 'All models', reading: /all models\s*36%,\s*resets\s*\S/ },
  ];

  it.each(bars)('shows the $label bar with its percent and its reset', async ({ reading }) => {
    const page = await mountButton(ANSWERED);

    await page.press();

    expect(page.shown()).toMatch(reading);
  });

  // Behaviour 40: "its result is two labelled bars"; the answer's third line is one model's own limit.
  it('shows no third bar', async () => {
    const page = await mountButton(ANSWERED);

    await page.press();

    const shown = page.shown();
    expect({ answered: shown.includes('11%'), third: shown.includes('fable') }).toEqual({ answered: true, third: false });
  });

  // ui-revision Behaviour 10: while Check plan usage runs, its label counts the elapsed seconds. The count is
  // kept current by a once-per-second clock not aligned to the press, so after 3 s it reads 2 or 3 (ledger Round 2).
  it('reads Checking plan usage... with the elapsed seconds while the press waits for its answer', async () => {
    const page = await mountButton('held');
    const reading = (): { label: boolean; seconds: string | undefined } => {
      const label = norm(page.button().textContent);
      const prefix = 'checking plan usage...';
      return { label: label.startsWith(prefix), seconds: /\d+/.exec(label.slice(prefix.length))?.[0] };
    };

    await page.press();
    const first = reading();
    await vi.advanceTimersByTimeAsync(3_000);
    await settle();
    const later = reading();

    const counted = later.seconds === '2' || later.seconds === '3';
    expect({ first, later: { label: later.label, counted } }).toEqual({ first: { label: true, seconds: '0' }, later: { label: true, counted: true } });
  });

  it('disables the button while the press waits for its answer', async () => {
    const page = await mountButton('held');

    await page.press();

    expect(page.button().hasAttribute('disabled')).toBe(true);
  });

  // Behaviour 41: a reset text that breaks the 60-character rule comes as null, and the line shows "reset time not read".
  it('shows reset time not read for a line whose reset text was not read', async () => {
    const page = await mountButton({ ok: true, at: AT, lines: [{ label: 'session', percent: 11, reset: null }] });

    await page.press();

    const shown = page.shown();
    expect({ line: /session\s*11%/.test(shown), notRead: shown.includes('reset time not read') }).toEqual({ line: true, notRead: true });
  });

  // Failure 48: Live says the message.
  it('shows the message of a failed check', async () => {
    const page = await mountButton({ ok: false, at: AT, message: 'plan usage did not answer within 20 s' });

    await page.press();

    expect(page.shown()).toContain('plan usage did not answer within 20 s');
  });

  it('shows no plan usage after the person leaves the page and comes back', async () => {
    const page = await mountButton(ANSWERED);
    await page.press();
    const before = page.shown().includes('11%');

    await page.leaveAndReturn();

    expect({ before, after: page.shown().includes('11%') }).toEqual({ before: true, after: false });
  });
});
