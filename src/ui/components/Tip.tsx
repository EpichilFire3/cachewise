import { useId, type ReactNode } from 'react';
import { useDisplayMode } from '../lib/displayMode';
import { useWorkingRow } from '../lib/workingStore';
import { TipOn } from './TipOn';
import { WorkingList } from './WorkingList';

function PopoverTip({ tip, children }: TipProps) {
  return (
    <TipOn
      tip={tip}
      trigger={({ id, onClick }) => (
        <button type="button" className="tip" popoverTarget={id} popoverTargetAction="show" aria-describedby={id} onClick={onClick}>
          {children}
        </button>
      )}
    />
  );
}

interface TipProps {
  tip: string;
  children: ReactNode;
}

/** Every displayed number carries its inputs: in a popover in Regular, and as printed text in Accessible (under the figure, or under its table row). */
export function Tip({ tip, children }: TipProps) {
  const id = useId();
  const rowWorking = useWorkingRow();
  const isAccessible = useDisplayMode() === 'accessible';
  if (!tip) return <>{children}</>;
  if (!isAccessible) return <PopoverTip tip={tip}>{children}</PopoverTip>;
  if (rowWorking) {
    rowWorking.set(id, { figure: children, tip });
    return <>{children}</>;
  }
  return (
    <>
      {children}
      <WorkingList items={[{ figure: children, tip }]} />
    </>
  );
}
