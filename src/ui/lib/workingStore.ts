import { createContext, useContext, type ReactNode } from 'react';

/** One figure and its working: the figure is the term of the definition list, each line of the tip a definition. */
export interface Working {
  figure: ReactNode;
  tip: string;
}

/** Where the Tips of one group of figures leave their working in Accessible, to print it together under them (Behaviour 18); provided by TipRow for a table row and by StoryPicture for a save card. */
export const WorkingContext = createContext<Map<string, Working> | null>(null);

/** The map of the group of figures the caller sits in; null outside one. */
export const useWorkingRow = (): Map<string, Working> | null => useContext(WorkingContext);
