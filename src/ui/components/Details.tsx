import { createContext, useContext, useState, type ReactNode } from 'react';

interface DetailsState {
  isOpen: boolean;
  toggle: () => void;
}

const DetailsContext = createContext<DetailsState>({ isOpen: false, toggle: () => undefined });

/** Whether the nearest Details has its figures' inputs shown. */
export const useDetailsOpen = (): boolean => useContext(DetailsContext).isOpen;

/** One card or table: the figures inside it show their inputs once its DetailsButton is pressed. Draws nothing itself. */
export function Details({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  return <DetailsContext value={{ isOpen, toggle: () => setOpen(!isOpen) }}>{children}</DetailsContext>;
}

/** The one keyboard stop that stands for every figure of its Details; `of` names the card or table for a screen reader. */
export function DetailsButton({ of }: { of?: string }) {
  const { isOpen, toggle } = useContext(DetailsContext);
  const text = isOpen ? 'Hide details' : 'Show details';
  return (
    <button type="button" className="details-toggle" aria-expanded={isOpen} aria-label={of && `${text}: ${of}`} onClick={toggle}>
      {text}
    </button>
  );
}
