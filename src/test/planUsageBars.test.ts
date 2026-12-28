import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlanUsage } from '../core/planUsage';
import { Live } from '../ui/screens/Live';
import { fakeClockAndFrames } from './conceptRig';
import { shapeOf } from './controlRig';
import { norm, settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { elementsIn, type FakeElement } from './fakePage';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';
import { buttonsIn } from './theme';

// Spec ui-declutter Behaviour 40 (ticket #98): "Plan usage is a secondary button with the gauge icon; its result is two
// labelled bars". The words beside the bars are in planUsageButton.test.ts, the button's kind in buttonKinds.test.ts. The
// spec does not give a bar's markup, so a bar is told by its length: an element that carries the percent in an attribute
// or in its style, as 43, 43% or 0.43.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Percents that no size, colour or drawing of an icon is likely to hold. */
const ANSWER: PlanUsage = {
  ok: true,
  at: NOW,
  lines: [
    { label: 'session', percent: 43, reset: 'Dec 16, 7:30pm (Asia/Kolkata)' },
    { label: 'all models', percent: 71, reset: 'Dec 16, 7:30pm (Asia/Kolkata)' },
  ],
};

/** Keeps the custom properties React sets on the elements drawn from now on; the fake page drops them. */
function keepCustomProperties(root: FakeElement): void {
  const page = root.ownerDocument;
  if (page === null) throw new Error('the button is on no page');
  const make = page.createElement.bind(page);
  const createElementKeeping = (tag: string): FakeElement => {
    const element = make(tag);
    element.style['setProperty'] = (name: string, value: string) => {
      element.style[name] = value;
    };
    return element;
  };
  Object.assign(page, { createElement: createElementKeeping });
}

/** The plan usage button after a press that the stand-in server answers with ANSWER. */
async function pressed(): Promise<FakeElement> {
  const page = await openMode(
    { kind: 'working' },
    async () => {
      fakeClockAndFrames();
      vi.stubGlobal('fetch', (input: unknown) => {
        const path = input instanceof Request ? input.url : String(input);
        return path.endsWith('/api/live/plan-usage') ? Promise.resolve(Response.json(ANSWER)) : Promise.reject(new Error(`unhandled request: ${path}`));
      });
      return createElement((await import('../ui/components/CheckPlanUsage')).CheckPlanUsage);
    },
    NOW,
  );
  pages.push(page);
  keepCustomProperties(page.root);
  await page.pressSaying('plan usage');
  for (let turn = 0; turn < 5; turn++) {
    await vi.advanceTimersByTimeAsync(20);
    await settle();
  }
  return page.root;
}

const NOT_A_LENGTH = ['class', 'id', 'd', 'aria-labelledby', 'aria-describedby'];

/** Whether the element carries the number in an attribute or in its style. */
function carries(element: FakeElement, percent: number): boolean {
  const attributes = [...element.attributes].filter(([name]) => !NOT_A_LENGTH.includes(name)).map(([, value]) => String(value));
  const styles = Object.values(element.style).filter((value) => typeof value === 'string' || typeof value === 'number').map(String);
  return [...attributes, ...styles].some((value) => new RegExp(`(?<!\\d)${percent}(?!\\d)`).test(value));
}

describe('the Plan usage button', () => {
  it('has the gauge icon', () => {
    const markup = renderSeeded([[['live'], liveResponse([])]], createElement(Live), NOW);
    const button = buttonsIn(markup).find(({ inner }) => said(inner).includes('plan usage'));

    expect(button?.inner).toContain(shapeOf('gauge'));
  });
});

describe('the result of Plan usage', () => {
  it.each([{ label: 'Session', percent: 43 }, { label: 'All models', percent: 71 }])('draws a bar as long as the $percent% of $label', async ({ percent }) => {
    const root = await pressed();

    expect(elementsIn(root).filter((element) => carries(element, percent)).length).toBeGreaterThan(0);
  });

  it('is not a list', async () => {
    const root = await pressed();

    expect({ answered: norm(root.textContent).includes('43%'), lists: elementsIn(root).filter((element) => ['UL', 'OL', 'LI'].includes(element.nodeName)).length }).toEqual({ answered: true, lists: 0 });
  });
});
