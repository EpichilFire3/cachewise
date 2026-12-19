import type { ReactNode } from 'react';
import { useDisplayMode } from '../lib/displayMode';
import { WorkingContext, type Working } from '../lib/workingStore';
import { WorkingList } from './WorkingList';

/** A paragraph whose figures' Tips print their working in Accessible in a list after it, never inside it (Behaviour 34). */
export function Sentence({ className, children }: { className?: string; children: ReactNode }) {
  if (useDisplayMode() === 'regular') return <p className={className}>{children}</p>;
  // Filled while the paragraph renders, which React does before it reaches the sibling list below.
  const found = new Map<string, Working>();
  return (
    <WorkingContext value={found}>
      <p className={className}>{children}</p>
      <Workings found={found} />
    </WorkingContext>
  );
}

function Workings({ found }: { found: Map<string, Working> }) {
  return found.size === 0 ? null : <WorkingList items={[...found.values()]} />;
}
