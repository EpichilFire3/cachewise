import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMinutesField, type MinutesField } from './minutesFieldRig';

// Ticket #30, and Behaviour 1 of the milestone 3 spec: M is a whole number of minutes from 1 to 30, so
// each of them can be typed into the field. Typing keeps the focus and saves the number that was meant,
// not its first digit; a number M cannot be is never saved; a change made in another tab is shown.

const mounted: MinutesField[] = [];

async function mount(...options: Parameters<typeof mountMinutesField>): Promise<MinutesField> {
  const field = await mountMinutesField(...options);
  mounted.push(field);
  return field;
}

afterEach(() => {
  mounted.splice(0).forEach((field) => field.unmount());
  vi.useRealTimers();
});

describe('the minutes before cold field', () => {
  const typed: { from: number; text: string; minutes: number }[] = [
    { from: 10, text: '15', minutes: 15 },
    { from: 20, text: '10', minutes: 10 },
    { from: 1, text: '30', minutes: 30 },
  ];

  it.each(typed)('keeps the focus and saves only $minutes when $text is typed over $from', async ({ from, text, minutes }) => {
    const field = await mount(from);

    await field.typeOver(text);
    await field.rest();

    expect({ ...field.state(), saved: field.saved(), sent: field.sent() }).toEqual({ shown: text, focused: true, saved: minutes, sent: [minutes] });
  });

  it('moves three steps and keeps the focus when the up arrow is pressed three times', async () => {
    const field = await mount(10);

    for (let i = 0; i < 3; i++) await field.arrowUp();
    await field.rest();

    expect({ ...field.state(), saved: field.saved() }).toEqual({ shown: '13', focused: true, saved: 13 });
  });

  const refused: { what: string; text: string }[] = [
    { what: 'above 30', text: '45' },
    { what: 'below 1', text: '0' },
    { what: 'not whole', text: '2.5' },
  ];

  it.each(refused)('saves nothing and shows the saved 10 again once left when the number typed is $what', async ({ text }) => {
    const field = await mount(10);

    await field.typeOver(text);
    await field.leave();

    expect({ shown: field.state().shown, saved: field.saved(), sent: field.sent() }).toEqual({ shown: '10', saved: 10, sent: [] });
  });

  it('shows the minutes another tab saved while this field is not being edited', async () => {
    const field = await mount(10, false);

    await field.saveElsewhere(20);

    expect({ shown: field.state().shown, sent: field.sent() }).toEqual({ shown: '20', sent: [] });
  });

  it('still saves a number typed just before the screen closes', async () => {
    const field = await mount(10);

    await field.typeOver('15');
    expect(field.sent()).toEqual([]);
    await field.close();
    await field.rest();

    expect({ saved: field.saved(), sent: field.sent() }).toEqual({ saved: 15, sent: [15] });
  });

  it('keeps the text typed while a save is on its way when its answer arrives, and then saves that text', async () => {
    const field = await mount(10, true, true);
    await field.typeOver('15');
    await field.rest();
    expect(field.sent()).toEqual([15]);

    await field.typeOver('20');
    await field.answer();
    expect({ ...field.state(), sent: field.sent() }).toEqual({ shown: '20', focused: true, sent: [15] });

    await field.rest();
    await field.answer();
    expect({ ...field.state(), saved: field.saved(), sent: field.sent() }).toEqual({ shown: '20', focused: true, saved: 20, sent: [15, 20] });
  });
});
