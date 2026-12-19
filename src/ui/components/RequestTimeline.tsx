import type { CSSProperties } from 'react';
import { MINUTE, staysWarm, WINDOW_MS } from '../../core/keepWarm';
import type { TimelineRequest } from '../../core/howItWorks';
import { formatDuration } from '../lib/format';
import { formatTime } from '../../core/wording';
import { readHeatColour } from '../lib/heat';
import { ChartEmpty } from './ChartEmpty';
import { ChartTips } from './ChartTips';
import { ChartValues } from './ChartValues';

const [W, H, PAD, PITCH, BAR] = [1000, 130, 16, 64, 46];
const MOST = Math.floor((W - 2 * PAD) / PITCH);
const [NODE_Y, BAR_Y] = [30, 24];
const TITLE = 'The requests of this cache timeline in order, and the time away after the last';

interface Span {
  key: string;
  ts: number;
  x: number;
  /** The share of the window that had run out when the next request came, or the time away has so far. */
  share: number;
  isCold: boolean;
  label: string;
  title: string;
}

interface RequestTimelineProps {
  /** In time order, ending at the request the screen's numbers come from. */
  requests: TimelineRequest[];
  awayMinutes: number;
}

/** Requests in order on one cache timeline, the share of the window each gap used up, and the time away draining the last window. The oldest are left out when they do not fit. */
export function RequestTimeline({ requests, awayMinutes }: RequestTimelineProps) {
  const shown = requests.slice(-MOST);
  const skipped = requests.length - shown.length;
  const last = shown.at(-1);
  if (!last) return <ChartEmpty />;
  const x = (i: number) => PAD + i * PITCH + 8;
  // Centred under the last bar, the caption ran off whichever edge that bar was near: it hangs from the side with room.
  const isCaptionRight = x(shown.length - 1) > W / 2;
  const spans: Span[] = shown.map((r, i) => {
    const next = shown[i + 1];
    const gapMs = next ? next.ts - r.ts : awayMinutes * MINUTE;
    const length = formatDuration(gapMs);
    return {
      key: `${skipped + i}`,
      ts: r.ts,
      x: x(i),
      share: gapMs / WINDOW_MS[r.window],
      isCold: !staysWarm(gapMs, r.window),
      label: length,
      title: next ? `${length} before the next request, of a ${r.window} window` : `${length} away so far, of a ${r.window} window`,
    };
  });

  const rows = spans.map((s) => ({ key: s.key, cells: [formatTime(s.ts), s.isCold ? 'cold' : `${Math.round(s.share * 100)}%`, s.title] }));

  const tipOf = (key: string) => {
    const span = spans.find((s) => s.key === key.slice(key.indexOf('-') + 1));
    return key.startsWith('node-') ? span && formatTime(span.ts) : span?.title;
  };

  return (
    <>
      <ChartTips tipOf={tipOf}>
        {({ role, trigger }) => (
          <figure>
            <div className="scroll">
              <svg viewBox={`0 0 ${W} ${H}`} role={role} aria-label={TITLE} className="chart timeline">
                {spans.map((s, i) => (
                  <g key={s.key}>
                    <circle className={i === spans.length - 1 ? 'node median' : 'node'} cx={s.x} cy={NODE_Y} r={6} {...trigger(`node-${s.key}`, 'Request')} />
                    <rect className="track" x={s.x + 10} y={BAR_Y} width={BAR} height={12} rx={3} />
                    <rect
                      className={s.isCold ? 'span cold' : 'span'}
                      x={s.x + 10}
                      y={BAR_Y}
                      width={Math.min(1, s.share) * BAR}
                      height={12}
                      rx={3}
                      style={{ '--heat': readHeatColour(1 - s.share) } as CSSProperties}
                      {...trigger(`span-${s.key}`, `Time to the next request, ${s.label}`)}
                    />
                    <text className="axis" x={s.x + 10 + BAR / 2} y={NODE_Y + 28} textAnchor="middle">
                      {s.label}
                    </text>
                    <text className="axis" x={s.x + 10 + BAR / 2} y={NODE_Y + 48} textAnchor="middle">
                      {s.isCold ? 'cold' : `${Math.round(s.share * 100)}%`}
                    </text>
                  </g>
                ))}
                <text className="axis" x={isCaptionRight ? x(shown.length - 1) + 10 + BAR : x(shown.length - 1) - 8} y={H - 14} textAnchor={isCaptionRight ? 'end' : 'start'}>
                  this request, then the time away
                </text>
              </svg>
            </div>
            <figcaption>
              Each bar is one window. Its filled part is how much of it had run out when the next request came; a gap longer than the window is cold.
              {skipped > 0 && ` ${skipped} earlier requests do not fit and are left out.`}
            </figcaption>
          </figure>
        )}
      </ChartTips>
      <ChartValues title={TITLE} columns={['Request at', 'Window used', 'Inputs']} rows={rows} />
    </>
  );
}
