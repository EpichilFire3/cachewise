import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPlayback, type Rig, type Sample } from './playbackRig';

// Spec Behaviour 28 (play moves the slider from where it is to the end in 7 to 9 seconds, then stops;
// pressed at the end it starts from 0; it pauses; nothing moves by itself and nothing loops) and 29
// (with reduced motion, 3 to 6 still positions with at least one before and one after the cache goes
// cold). The slider's value is minutes away, its end twice the window. The clock is faked.

const mounted: Rig[] = [];

function mount(options: Parameters<typeof mountPlayback>[0]): Rig {
  const rig = mountPlayback(options);
  mounted.push(rig);
  return rig;
}

afterEach(() => {
  mounted.splice(0).forEach((rig) => rig.unmount());
  vi.useRealTimers();
});

/** When the value first stood at the end, or NaN when it never did. */
function arrival(samples: Sample[], end: number): number {
  return samples.find((s) => s.value === end)?.ms ?? Number.NaN;
}

describe('playback', () => {
  const starts: { start: number }[] = [{ start: 0 }, { start: 60 }, { start: 120 }];

  it.each(starts)('reaches the end in 7 to 9 seconds when played from $start of 120', ({ start }) => {
    const rig = mount({ start, max: 120 });
    rig.toggle();

    const ms = arrival(rig.run(10_000).filter((s) => s.ms > 1_000), 120);

    expect({ ms, inTime: ms >= 7_000 && ms <= 9_000 }).toMatchObject({ inTime: true });
  });

  it('stays at the end, stopped, for 20 seconds after it arrives', () => {
    const rig = mount({ start: 0, max: 120 });
    rig.toggle();
    rig.run(9_000);

    const after = rig.run(20_000);

    expect({ values: [...new Set(after.map((s) => s.value))], playing: rig.playing() }).toEqual({ values: [120], playing: false });
  });

  it('moves on from where the slider stands, never back', () => {
    const rig = mount({ start: 60, max: 120 });
    rig.toggle();

    const values = rig.run(4_000).map((s) => s.value);

    expect({ lowest: Math.min(...values) >= 60, sorted: values }).toEqual({ lowest: true, sorted: [...values].sort((a, b) => a - b) });
  });

  it('starts from 0 when pressed at the end', () => {
    const rig = mount({ start: 120, max: 120 });
    rig.toggle();

    rig.run(1_000);

    expect({ value: rig.value(), nearStart: rig.value() < 60, playing: rig.playing() }).toMatchObject({ nearStart: true, playing: true });
  });

  it('is playing, and has moved, part of the way through', () => {
    const rig = mount({ start: 0, max: 120 });
    rig.toggle();

    rig.run(4_000);

    expect({ moved: rig.value() > 0 && rig.value() < 120, playing: rig.playing() }).toEqual({ moved: true, playing: true });
  });

  const stops: { what: string; stop: (rig: Rig) => void }[] = [
    { what: 'a second press', stop: (rig) => rig.toggle() },
    { what: 'a pause', stop: (rig) => rig.pause() },
  ];

  it.each(stops)('holds still after $what', ({ stop }) => {
    const rig = mount({ start: 0, max: 120 });
    rig.toggle();
    rig.run(3_000);
    stop(rig);
    const held = rig.value();

    const after = rig.run(10_000);

    expect({ partWay: held > 0 && held < 120, values: [...new Set(after.map((s) => s.value))], playing: rig.playing() }).toEqual({ partWay: true, values: [held], playing: false });
  });

  const motions: { what: string; reduced: boolean }[] = [
    { what: 'full motion', reduced: false },
    { what: 'reduced motion', reduced: true },
  ];

  it.each(motions)('does not move before it is toggled, with $what', ({ reduced }) => {
    const rig = mount({ start: 0, max: 120, reduced });

    const values = rig.run(20_000).map((s) => s.value);

    expect({ values: [...new Set(values)], playing: rig.playing() }).toEqual({ values: [0], playing: false });
  });
});

describe('playback with reduced motion', () => {
  const windows: { window: string; minutes: number; max: number }[] = [
    { window: '1-hour', minutes: 60, max: 120 },
    { window: '5-minute', minutes: 5, max: 10 },
  ];

  it.each(windows)('steps through 3 to 6 still positions on both sides of the $window window', ({ minutes, max }) => {
    const rig = mount({ start: 0, max, reduced: true });
    rig.toggle();

    const positions = [...new Set(rig.run(12_000).map((s) => s.value))].filter((value) => value !== 0);

    expect({
      positions,
      threeToSix: positions.length >= 3 && positions.length <= 6,
      before: positions.some((value) => value <= minutes),
      after: positions.some((value) => value > minutes),
    }).toMatchObject({ threeToSix: true, before: true, after: true });
  });

  it('stops at the end', () => {
    const rig = mount({ start: 0, max: 120, reduced: true });
    rig.toggle();
    rig.run(12_000);

    const after = rig.run(12_000);

    expect({ values: [...new Set(after.map((s) => s.value))], playing: rig.playing() }).toEqual({ values: [120], playing: false });
  });
});
