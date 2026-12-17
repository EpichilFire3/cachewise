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
  /** For an icon that stands beside the figure: what the working is of. Regular draws the icon as the trigger; Accessible draws nothing there and prints the working under this term, so the icon's label does not widen the cell. */
  of?: ReactNode;
}

/** Every displayed number carries its inputs: in a popover in Regular, and as printed text in Accessible (under the figure, or under its table row). */
export function Tip({ tip, children, of }: TipProps) {
  const id = useId();
  const rowWorking = useWorkingRow();
  const isAccessible = useDisplayMode() === 'accessible';
  if (!tip) return <>{children}</>;
  if (!isAccessible) return <PopoverTip tip={tip}>{children}</PopoverTip>;
  const shown = of === undefined ? children : null;
  const working = { figure: of ?? children, tip };
  if (rowWorking) {
    rowWorking.set(id, working);
    return <>{shown}</>;
  }
  return (
    <>
      {shown}
      <WorkingList items={[working]} />
    </>
  );
}
