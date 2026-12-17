import { useDisplayMode } from '../lib/displayMode';
import activity from '../icons/activity.svg?raw';
import arrowDown from '../icons/arrow-down.svg?raw';
import arrowUp from '../icons/arrow-up.svg?raw';
import ban from '../icons/ban.svg?raw';
import clock from '../icons/clock.svg?raw';
import flame from '../icons/flame.svg?raw';
import info from '../icons/info.svg?raw';
import snowflake from '../icons/snowflake.svg?raw';

/** The Lucide SVG files of icons/, with their licence beside them; bundled as text and drawn inline so they take the text colour. */
const ICONS = { activity, 'arrow-down': arrowDown, 'arrow-up': arrowUp, ban, clock, flame, info, snowflake };

export type IconName = keyof typeof ICONS;

/** A shape; Regular leaves its meaning to the shape, Accessible prints the label beside it so no icon stands alone. */
export function Icon({ name, label }: { name: IconName; label: string }) {
  const isAccessible = useDisplayMode() === 'accessible';
  return (
    <span className="icon-label">
      {/* The markup is this repo's own file bundled at build time, never data from a request. */}
      <span className="icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
      {isAccessible ? <span> {label}</span> : <span className="sr-only">{label}</span>}
    </span>
  );
}
