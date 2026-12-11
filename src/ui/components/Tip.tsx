import type { ReactNode } from 'react';

interface TipProps {
  tip: string;
  children: ReactNode;
}

/** Every displayed number carries its inputs in a hover. */
export function Tip({ tip, children }: TipProps) {
  return (
    <span className="tip" title={tip} tabIndex={0}>
      {children}
    </span>
  );
}
