import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountPlayback, type Rig, type Sample } from './playbackRig';

// Spec e7-concept-walkthrough Behaviour 14 (one press runs the story from where it stands to the end, 39 to
// 41 seconds from the first moment), 15 (Play at the end starts again) and 21 (with stills, each stays up
// for 5 seconds: seven steps in 35 seconds), and the technical constraint that the existing playback takes a
// length and a list of stills. The Guide's default is playback.test.ts. The clock is faked; the shape here
// is eight stills over 40 seconds, its second still a made-up moment of the second beat.

const STILLS = [0, 7_000, 13_900, 18_900, 22_900, 30_900, 34_900, 40_000];
const STORY = { max: 40_000, shape: { length: 40_000, stills: STILLS } };

const mounted: Rig[] = [];

function mount(start: number, reduced = false): Rig {
  const rig = mountPlayback({ start, reduced, ...STORY });
  mounted.push(rig);
  return rig;
}

afterEach(() => {
  mounted.splice(0).forEach((rig) => rig.unmount());
  vi.useRealTimers();
});

/** Each value the story moved to, with the second it did. */
function steps(samples: Sample[], from: number): { value: number; second: number }[] {
  return samples.filter((s, k) => s.value !== (samples[k - 1]?.value ?? from)).map((s) => ({ value: s.value, second: Math.round(s.ms / 1_000) }));
}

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

describe('a story playback with reduced motion', () => {
  it('steps through the stills at 5-second steps and stops on the last after 35 seconds', () => {
    const rig = mount(0, true);
    rig.toggle();

    const samples = rig.run(50_000);

    expect({ steps: steps(samples, 0), playing: rig.playing() }).toEqual({
      steps: [
        { value: 7_000, second: 5 },
        { value: 13_900, second: 10 },
        { value: 18_900, second: 15 },
        { value: 22_900, second: 20 },
        { value: 30_900, second: 25 },
        { value: 34_900, second: 30 },
        { value: 40_000, second: 35 },
      ],
      playing: false,
    });
  });

  it('shows the first still at once when played at the end, and the second 5 seconds later', () => {
    const rig = mount(40_000, true);
    rig.toggle();

    const samples = rig.run(6_000);

    expect(steps(samples, 40_000)).toEqual([
      { value: 0, second: 0 },
      { value: 7_000, second: 5 },
    ]);
  });
});
