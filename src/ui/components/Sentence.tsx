import type { ReactNode } from 'react';
import { WithWorkings } from './WithWorkings';

/** A paragraph whose figures' Tips print their working in Accessible in a list after it, never inside it (Behaviour 34). */
export const Sentence = ({ className, children }: { className?: string; children: ReactNode }) => (
  <WithWorkings>
    <p className={className}>{children}</p>
  </WithWorkings>
);
