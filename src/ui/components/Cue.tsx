import { Icon, type IconName } from './Icon';

const CUES = {
  working: { icon: 'activity', word: 'working' },
  warm: { icon: 'flame', word: 'warm' },
  cold: { icon: 'snowflake', word: 'cold' },
  more: { icon: 'arrow-up', word: 'more' },
  less: { icon: 'arrow-down', word: 'less' },
  uncached: { icon: 'ban', word: 'uncached' },
  busy: { icon: 'clock', word: 'busy' },
} as const satisfies Record<string, { icon: IconName; word: string }>;

type CueKind = keyof typeof CUES;

/** A colour cue paired with its shape, and in Accessible with its word too (Behaviours 17, 18); "more" is warn red, "less" the foreground colour. */
export function Cue({ kind }: { kind: CueKind }) {
  const { icon, word } = CUES[kind];
  return (
    <span className={`cue cue-${kind}`}>
      <Icon name={icon} label={word} />
    </span>
  );
}

/** The cue of each cache state: a waiting session is warm (burnt orange), a cold one cold (indigo), a working one neither. */
export const CUE_OF_STATE = { working: 'working', waiting: 'warm', cold: 'cold' } as const satisfies Record<string, CueKind>;
