import type { CSSProperties } from 'react';

export const BLOCKS = 20;
const [BLOCK_W, GAP, H] = [28, 4, 36];

interface BlocksProps {
  /** One class per block, in order; the stylesheet colours each by it. */
  kinds: string[];
  /** A CSS colour for the blocks that use the heat variable. */
  heat?: string;
  /** What the row shows, for a screen reader; without it the row is decoration for the text beside it. */
  label?: string;
}

/** A row of equal blocks, each a share of the prefix. */
export function Blocks({ kinds, heat, label }: BlocksProps) {
  const width = kinds.length * (BLOCK_W + GAP) - GAP;
  return (
    <svg viewBox={`0 0 ${width} ${H}`} role={label ? 'img' : 'presentation'} aria-label={label} className="blocks" style={heat ? ({ '--heat': heat } as CSSProperties) : undefined}>
      {kinds.map((kind, i) => (
        <rect key={i} className={`block ${kind}`} x={i * (BLOCK_W + GAP)} width={BLOCK_W} height={H} rx={3} />
      ))}
    </svg>
  );
}
