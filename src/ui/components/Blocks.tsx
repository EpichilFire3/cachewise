export const BLOCKS = 20;
const [BLOCK_W, GAP, H] = [28, 4, 36];

interface BlocksProps {
  /** One class per block, in order; the stylesheet colours each by it. */
  kinds: string[];
}

/** A row of equal blocks, each a share of the prefix; decoration for the text beside it. */
export function Blocks({ kinds }: BlocksProps) {
  const width = kinds.length * (BLOCK_W + GAP) - GAP;
  return (
    <svg viewBox={`0 0 ${width} ${H}`} role="presentation" className="blocks">
      {kinds.map((kind, i) => (
        <rect key={i} className={`block ${kind}`} x={i * (BLOCK_W + GAP)} width={BLOCK_W} height={H} rx={3} />
      ))}
    </svg>
  );
}
