import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMinutesField, type MinutesField } from './minutesFieldRig';

// Spec ui-declutter-and-cache-actions Behaviour 65: "Lead time" is a select of 1, 2, 5, 10, 15, 20 and 30 minutes. As
// ticket #30 asked of the field it replaces: a choice keeps the focus and saves the number that was meant, and a
// change made in another tab is shown.

const mounted: MinutesField[] = [];

async function mount(...options: Parameters<typeof mountMinutesField>): Promise<MinutesField> {
  const field = await mountMinutesField(...options);
  mounted.push(field);
  return field;
}

afterEach(async () => {
  for (const field of mounted.splice(0)) await field.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the lead time select', () => {
  it('offers 1, 2, 5, 10, 15, 20 and 30 minutes', async () => {
    const field = await mount(10);

    expect(field.options()).toEqual(['1 min', '2 min', '5 min', '10 min', '15 min', '20 min', '30 min']);
  });

  const chosen: { from: number; option: string; minutes: number }[] = [
    { from: 10, option: '15 min', minutes: 15 },
    { from: 20, option: '10 min', minutes: 10 },
    { from: 1, option: '30 min', minutes: 30 },
  ];

  it.each(chosen)('keeps the focus and saves only $minutes when $option is chosen over $from', async ({ from, option, minutes }) => {
    const field = await mount(from);

    await field.choose(option);
    await field.rest();

    expect({ ...field.state(), saved: field.saved(), sent: field.sent() }).toEqual({ shown: option, focused: true, saved: minutes, sent: [minutes] });
  });

  it('shows the minutes another tab saved', async () => {
    const field = await mount(10);

    await field.saveElsewhere(20);

    expect({ shown: field.state().shown, sent: field.sent() }).toEqual({ shown: '20 min', sent: [] });
  });

  it('still saves a choice made just before the screen closes', async () => {
    const field = await mount(10);

    await field.choose('15 min');
    await field.close();
    await field.rest();

    expect({ saved: field.saved(), sent: field.sent() }).toEqual({ saved: 15, sent: [15] });
  });

  it('ends on the last choice when it is made while an earlier save is on its way', async () => {
    const field = await mount(10, true);
    await field.choose('15 min');

    await field.choose('20 min');
    await field.answerAll();
    await field.rest();

    expect({ shown: field.state().shown, saved: field.saved(), sent: field.sent() }).toEqual({ shown: '20 min', saved: 20, sent: [15, 20] });
  });
});
