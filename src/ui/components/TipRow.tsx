import type { ComponentProps } from 'react';
import { useDisplayMode } from '../lib/displayMode';
import { WorkingContext, type Working } from '../lib/workingStore';
import { WorkingList } from './WorkingList';

interface TipRowProps extends ComponentProps<'tr'> {
  /** The number of columns of the table, which the row under it spans. */
  cols: number;
}

/** A table row whose Tips print their working in Accessible in a full-width row under it, so no cell grows (Behaviour 18). */
export function TipRow({ cols, children, ...row }: TipRowProps) {
  if (useDisplayMode() === 'regular') return <tr {...row}>{children}</tr>;
  // Filled while the cells render, which React does before it reaches the sibling row below; keyed by each Tip's id, so a repeated render adds nothing.
  const found = new Map<string, Working>();
  return (
    <WorkingContext value={found}>
      <tr {...row}>{children}</tr>
      <WorkingRow found={found} cols={cols} />
    </WorkingContext>
  );
}

function WorkingRow({ found, cols }: { found: Map<string, Working>; cols: number }) {
  if (found.size === 0) return null;
  return (
    <tr className="working-row">
      <td colSpan={cols}>
        <WorkingList items={[...found.values()]} />
      </td>
    </tr>
  );
}
