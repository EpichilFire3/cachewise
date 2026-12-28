import { useDisplayMode } from '../lib/displayMode';
import activity from '../icons/activity.svg?raw';
import arrowDown from '../icons/arrow-down.svg?raw';
import arrowUp from '../icons/arrow-up.svg?raw';
import archive from '../icons/archive.svg?raw';
import ban from '../icons/ban.svg?raw';
import bell from '../icons/bell.svg?raw';
import bookOpen from '../icons/book-open.svg?raw';
import check from '../icons/check.svg?raw';
import chevronLeft from '../icons/chevron-left.svg?raw';
import chevronRight from '../icons/chevron-right.svg?raw';
import clock from '../icons/clock.svg?raw';
import copy from '../icons/copy.svg?raw';
import ellipsis from '../icons/ellipsis.svg?raw';
import externalLink from '../icons/external-link.svg?raw';
import flame from '../icons/flame.svg?raw';
import flaskConical from '../icons/flask-conical.svg?raw';
import folder from '../icons/folder.svg?raw';
import gauge from '../icons/gauge.svg?raw';
import house from '../icons/house.svg?raw';
import info from '../icons/info.svg?raw';
import lightbulb from '../icons/lightbulb.svg?raw';
import pause from '../icons/pause.svg?raw';
import pin from '../icons/pin.svg?raw';
import play from '../icons/play.svg?raw';
import radio from '../icons/radio.svg?raw';
import rotateCcw from '../icons/rotate-ccw.svg?raw';
import save from '../icons/save.svg?raw';
import settings from '../icons/settings.svg?raw';
import snowflake from '../icons/snowflake.svg?raw';
import split from '../icons/split.svg?raw';
import terminal from '../icons/terminal.svg?raw';
import triangleAlert from '../icons/triangle-alert.svg?raw';

/** The Lucide SVG files of icons/, with their licence beside them; bundled as text and drawn inline so they take the text colour. At most 32. */
const ICONS = { activity, 'arrow-down': arrowDown, 'arrow-up': arrowUp, archive, ban, bell, 'book-open': bookOpen, check, 'chevron-left': chevronLeft, 'chevron-right': chevronRight, clock, copy, ellipsis, 'external-link': externalLink, flame, 'flask-conical': flaskConical, folder, gauge, house, info, lightbulb, pause, pin, play, radio, 'rotate-ccw': rotateCcw, save, settings, snowflake, split, terminal, 'triangle-alert': triangleAlert };

export type IconName = keyof typeof ICONS;

/** A shape; Regular leaves its meaning to the shape, Accessible prints the label beside it so no icon stands alone. With no label the icon sits beside a visible word, or inside a control that has its own name, and says nothing. */
export function Icon({ name, label }: { name: IconName; label?: string }) {
  const isAccessible = useDisplayMode() === 'accessible';
  // The markup is this repo's own file bundled at build time, never data from a request.
  const shape = <span className="icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
  if (label === undefined) return shape;
  return (
    <span className="icon-label">
      {shape}
      {isAccessible ? <span> {label}</span> : <span className="sr-only">{label}</span>}
    </span>
  );
}
