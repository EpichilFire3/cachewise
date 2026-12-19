import type { ReactNode } from 'react';
import { useDisplayMode } from '../lib/displayMode';
import { WorkingContext, type Working } from '../lib/workingStore';
import { WorkingList } from './WorkingList';

/** A paragraph whose figures carry Tips. In Accessible their workings print together under the paragraph, never inside it (Behaviour 34). */
export function WorkedParagraph({ children }: { children: ReactNode }) {
  if (useDisplayMode() === 'regular') return <p>{children}</p>;
  // Filled while the paragraph renders, which React does before it reaches the sibling below; keyed by each Tip's id, so a repeated render adds nothing.
  const found = new Map<string, Working>();
  return (
    <WorkingContext value={found}>
      <p>{children}</p>
      <Workings found={found} />
    </WorkingContext>
  );
}

function Workings({ found }: { found: Map<string, Working> }) {
  return found.size === 0 ? null : <WorkingList items={[...found.values()]} />;
}
