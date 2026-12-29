import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPlayback, type Rig } from './playbackRig';

// Spec Behaviour 28 on the playback hook: play moves the value from where it is to the end, then stops; it pauses; nothing
// moves by itself and nothing loops. The hook takes the length of the whole range from its caller (spec
// ui-declutter-and-cache-actions Addendum 1, Technical constraints: its unpaced shape is removed), here a play of 40
// seconds. How long a play takes, and a play from the end, are in storyPlayback.test.ts; the still positions of reduced
// motion are read on the Concept screen, in conceptModeChange.test.ts. The clock is faked.

const LENGTH = 40_000;

const mounted: Rig[] = [];

function mount(start: number, reduced = false): Rig {
  const rig = mountPlayback({ start, max: LENGTH, reduced, shape: { length: LENGTH } });
  mounted.push(rig);
  return rig;
}

afterEach(() => {
  mounted.splice(0).forEach((rig) => rig.unmount());
  vi.useRealTimers();
});

describe('playback', () => {
  it('stays at the end, stopped, for 20 seconds after it arrives', () => {
    const rig = mount(0);
    rig.toggle();
    rig.run(LENGTH + 1_000);

    const after = rig.run(20_000);

    expect({ values: [...new Set(after.map((s) => s.value))], playing: rig.playing() }).toEqual({ values: [LENGTH], playing: false });
  });

  it('moves on from where the value stands, never back', () => {
    const rig = mount(20_000);
    rig.toggle();

    const values = rig.run(4_000).map((s) => s.value);

    expect({ moved: rig.value() > 20_000, lowest: Math.min(...values) >= 20_000, sorted: values }).toEqual({ moved: true, lowest: true, sorted: [...values].sort((a, b) => a - b) });
  });

  it('is playing, and has moved, part of the way through', () => {
    const rig = mount(0);
    rig.toggle();

    rig.run(4_000);

    expect({ moved: rig.value() > 0 && rig.value() < LENGTH, playing: rig.playing() }).toEqual({ moved: true, playing: true });
  });

  const stops: { what: string; stop: (rig: Rig) => void }[] = [
    { what: 'a second press', stop: (rig) => rig.toggle() },
    { what: 'a pause', stop: (rig) => rig.pause() },
  ];

  it.each(stops)('holds still after $what', ({ stop }) => {
    const rig = mount(0);
    rig.toggle();
    rig.run(3_000);
    stop(rig);
    const held = rig.value();

    const after = rig.run(10_000);

    expect({ partWay: held > 0 && held < LENGTH, values: [...new Set(after.map((s) => s.value))], playing: rig.playing() }).toEqual({ partWay: true, values: [held], playing: false });
  });

  const motions: { what: string; reduced: boolean }[] = [
    { what: 'full motion', reduced: false },
    { what: 'reduced motion', reduced: true },
  ];

  it.each(motions)('does not move before it is toggled, with $what', ({ reduced }) => {
    const rig = mount(0, reduced);

    const values = rig.run(20_000).map((s) => s.value);

    expect({ values: [...new Set(values)], playing: rig.playing() }).toEqual({ values: [0], playing: false });
  });
});
