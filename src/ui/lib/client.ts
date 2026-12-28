import { useSyncExternalStore } from 'react';
import { CLIENTS, type Client } from '../../core/continue';

const KEY = 'cachewise.client';
const listeners = new Set<() => void>();
// Undefined until a render or a subscription reads it, so each page load reads storage once; null: the person has chosen none.
let chosen: Client | null | undefined;

function readStored(): Client | null {
  try {
    const stored = localStorage.getItem(KEY);
    return CLIENTS.find((c) => c.id === stored)?.id ?? null;
  } catch {
    return null;
  }
}

/** Changes every Reopen control at once and keeps the choice for the next visit; a refused write leaves it set for the open page. */
function setClient(next: Client): void {
  chosen = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // The page keeps the choice it was just given.
  }
  listeners.forEach((notify) => notify());
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) chosen = undefined;
  };
}

const getSnapshot = (): Client | null => (chosen === undefined ? (chosen = readStored()) : chosen);

/** The client the person chose, else `first` (null: not known yet), which is never stored, and the function that chooses one. */
export const useClient = <First extends Client | null>(first: First): [Client | First, (next: Client) => void] => [useSyncExternalStore(subscribe, getSnapshot, () => null) ?? first, setClient];
