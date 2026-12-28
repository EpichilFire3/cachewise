import { layoutStrip, markFacts, type StripMark, type StripRow } from '../../core/turnStrip';
import { figureTip, formatDayTime } from '../../core/wording';
import { Capped } from './Capped';
import { ChartTips, type Trigger } from './ChartTips';
import { ChartValues } from './ChartValues';

const ROW_LIMIT = 8;
const TITLE = "The requests of this session's own conversation in log order";
const [LANE_HEIGHT, MARK_HEIGHT] = [18, 28];
/** What a mark receives the pointer over, as wide as the shortest gap on the narrowest panel (10.8px at 300px) so that marks one minute apart never share a pointer area and each keeps the pointer over its whole drawn shape. */
const HIT_WIDTH = 10;

/** Warm, cold and uncached differ in height and shape as well as fill: a round dot, a tall diamond, a flat hollow bar. */
const SHAPES = {
  warm: 'M-3,0 a3,3 0 1,0 6,0 a3,3 0 1,0 -6,0Z',
  cold: 'M0,-12 L3,0 L0,12 L-3,0Z',
  uncached: 'M-3,-2 H3 V2 H-3Z',
} as const;

function Row({ row, index, total, trigger, role }: { row: StripRow; index: number; total: number; trigger: Trigger; role: 'img' | 'group' }) {
  const lanes = row.lanes * LANE_HEIGHT;
  const middle = lanes + MARK_HEIGHT / 2;
  const last = row.marks.at(-1)?.x ?? 0;
  return (
    <svg className="strip" width="100%" height={lanes + MARK_HEIGHT} role={role} aria-label={`${TITLE}, row ${index + 1} of ${total}`}>
      <line className="rule" x1="0%" x2={`${last}%`} y1={middle} y2={middle} />
      {row.dividers.map((x, i) => (
        <line key={i} className="divider" x1={`${x}%`} x2={`${x}%`} y1={lanes} y2={lanes + MARK_HEIGHT} />
      ))}
      {row.breaks.map((b) => (
        <svg key={b.from} x={`${(b.from + b.to) / 2}%`} y={middle} overflow="visible">
          <path className="break" d="M-5,-9 L-1,9 M1,-9 L5,9" />
        </svg>
      ))}
      {row.labels.map((l) => (
        <text key={`${l.x}-${l.lane}`} x={`${l.x}%`} y={lanes - l.lane * LANE_HEIGHT - 4} textAnchor="middle">
          {l.text}
        </text>
      ))}
      {row.marks.map(({ mark, x }) => (
        <svg key={mark.key} x={`${x}%`} y={middle} overflow="visible">
          <path className={`mark ${mark.request.badge}`} d={SHAPES[mark.request.badge]} aria-hidden="true" />
          <rect className="hit" x={-HIT_WIDTH / 2} y={-MARK_HEIGHT / 2} width={HIT_WIDTH} height={MARK_HEIGHT} {...trigger(mark.key, `${formatDayTime(mark.request.ts)}, ${mark.request.badge}`)} />
        </svg>
      ))}
    </svg>
  );
}

interface TurnStripProps {
  marks: StripMark[];
  /** A press on a mark names its request. */
  onPress: (mark: StripMark) => void;
}

/** One mark per request of the session's own conversation, in rows that show eight at first, each mark pressed to reach its row in the Requests table (Behaviour 27 to 30). Positions are shares of the width, so the strip never scrolls sideways. */
export function TurnStrip({ marks, onPress }: TurnStripProps) {
  const rows = layoutStrip(marks);
  const byKey = new Map(marks.map((m) => [m.key, m]));
  const tipOf = (key: string) => {
    return figureTip(byKey.get(key)?.request.rewrite?.tokens ?? null, null);
  };
  const press = (key: string) => {
    const mark = byKey.get(key);
    if (mark) onPress(mark);
  };
  if (rows.length === 0) return null;

  return (
    <figure>
      <Capped items={rows} cap={ROW_LIMIT}>
        {(shown) => (
          <>
            <ChartTips tipOf={tipOf} onPress={press}>
              {({ role, trigger }) => (
                <div className="strip-rows">
                  {shown.map((row, i) => (
                    <Row key={row.marks[0]?.mark.key} row={row} index={i} total={rows.length} trigger={trigger} role={role} />
                  ))}
                </div>
              )}
            </ChartTips>
            <ChartValues
              title={TITLE}
              columns={['Request at', 'Request']}
              rows={shown.flatMap((row) => row.marks.map(({ mark }) => ({ key: mark.key, cells: [formatDayTime(mark.request.ts), markFacts(mark)] })))}
            />
          </>
        )}
      </Capped>
      <figcaption>
        <ul className="legend">
          {(['warm', 'cold', 'uncached'] as const).filter((kind) => marks.some((m) => m.request.badge === kind)).map((kind) => (
            <li key={kind}>
              <svg className="strip-key" width="1rem" height="1.5rem" viewBox="-8 -12 16 24" aria-hidden="true">
                <path className={`mark ${kind}`} d={SHAPES[kind]} />
              </svg>{' '}
              {kind}
            </li>
          ))}
        </ul>
        One mark for each request, in the order of the log. The space between two marks is the time between the requests, to scale from 1 to 10 minutes: a shorter gap takes the width of 1 minute so that marks stay apart, and a longer one takes
        the width of 10 minutes, with a break mark and its length written. A dashed line is a compaction. A label gives the tokens a rewrite re-read. A session's first request always starts cold, so its mark is cold and the sentence above does not count it. Press a mark to go to its row in the Requests table below.
      </figcaption>
    </figure>
  );
}
