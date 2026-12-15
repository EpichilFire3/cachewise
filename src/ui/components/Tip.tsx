import type { ReactNode } from 'react';
import { useDetailsOpen } from './Details';

interface TipProps {
  tip: string;
  children: ReactNode;
}

/** Every displayed number carries its inputs: in a hover, and beside it once its card's or table's Details are open, where a keyboard and a screen reader reach them. */
export function Tip({ tip, children }: TipProps) {
  const isOpen = useDetailsOpen();
  return (
    <>
      <span className="tip" title={isOpen ? undefined : tip}>
        {children}
      </span>
      {isOpen && tip && <small className="tip-text">{tip}</small>}
    </>
  );
}
