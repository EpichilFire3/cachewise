import { Icon } from './Icon';

/** The three words for a session's cache state, each with its shape; a waiting session is a warm one. */
const STATES = {
  working: { icon: 'activity', word: 'Working' },
  waiting: { icon: 'flame', word: 'Warm' },
  cold: { icon: 'snowflake', word: 'Cold' },
} as const;

/** A session's cache state, filled with its tint; it says something and is never a link. `isEnding` plays the fade of a window that has just ended. */
export function StateChip({ state, isEnding = false }: { state: keyof typeof STATES; isEnding?: boolean }) {
  const { icon, word } = STATES[state];
  return (
    <span className={`badge chip state-${state}${isEnding ? ' ended' : ''}`}>
      <Icon name={icon} /> {word}
    </span>
  );
}
