import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPlayback, type Rig } from './playbackRig';

// Spec e7-concept-walkthrough Behaviour 14 (one press runs the story from where it stands to the end, 39 to
// 41 seconds from the first moment) and 15 (Play at the end starts again). Pausing, holding still and stopping at the
// end are in playback.test.ts. The clock is faked; the shape here is a play of 40 seconds.

const STORY = { max: 40_000, shape: { length: 40_000 } };

const mounted: Rig[] = [];

function mount(start: number): Rig {
  const rig = mountPlayback({ start, ...STORY });
  mounted.push(rig);
  return rig;
}

afterEach(() => {
  mounted.splice(0).forEach((rig) => rig.unmount());
  vi.useRealTimers();
});

describe('a story playback', () => {
  const plays: { start: number; low: number; high: number }[] = [
    { start: 0, low: 39_000, high: 41_000 },
    { start: 20_000, low: 19_000, high: 21_000 },
  ];

  it.each(plays)('played from $start ms reaches the end between $low and $high ms', ({ start, low, high }) => {
    const rig = mount(start);
    rig.toggle();

    const ms = rig.run(43_000).find((s) => s.value === 40_000)?.ms ?? Number.NaN;

    expect({ ms, inTime: ms >= low && ms <= high, playing: rig.playing() }).toMatchObject({ inTime: true, playing: false });
  });

  it('starts again from the first moment when played at the end', () => {
    const rig = mount(40_000);
    rig.toggle();

    rig.run(1_000);

    expect({ value: rig.value(), nearStart: rig.value() < 2_000, playing: rig.playing() }).toMatchObject({ nearStart: true, playing: true });
  });
});
