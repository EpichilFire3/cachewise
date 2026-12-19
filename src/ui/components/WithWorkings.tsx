import type { ReactNode } from 'react';
import { useDisplayMode } from '../lib/displayMode';
import { WorkingContext, type Working } from '../lib/workingStore';
import { WorkingList } from './WorkingList';

/** Collects the workings of the figures inside it and prints them together under them in Accessible, as a table row does (TipRow); Regular leaves each in its popover. */
export function WithWorkings({ children }: { children: ReactNode }) {
  if (useDisplayMode() === 'regular') return children;
  // Filled while the children render, which React does before it reaches the sibling below.
  const found = new Map<string, Working>();
  return (
    <WorkingContext value={found}>
      {children}
      <Printed found={found} />
    </WorkingContext>
  );
}

function Printed({ found }: { found: Map<string, Working> }) {
  return found.size === 0 ? null : <WorkingList items={[...found.values()]} />;
}
