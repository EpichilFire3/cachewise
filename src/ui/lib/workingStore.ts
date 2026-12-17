import { createContext, useContext, type ReactNode } from 'react';

/** One figure and its working: the figure is the term of the definition list, each line of the tip a definition. */
export interface Working {
  figure: ReactNode;
  tip: string;
}

/** Where the Tips of one table row leave their working in Accessible, to print it in a full-width row under the row (Behaviour 18); provided by TipRow. */
export const WorkingContext = createContext<Map<string, Working> | null>(null);

/** The map of the table row the caller sits in; null outside a TipRow. */
export const useWorkingRow = (): Map<string, Working> | null => useContext(WorkingContext);
