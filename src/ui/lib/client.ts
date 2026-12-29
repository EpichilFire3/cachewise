import { useSyncExternalStore } from 'react';
import { CLIENTS, type Client } from '../../core/continue';
import { storedChoice } from './storedChoice';

// Null: the person has chosen none.
const choice = storedChoice<Client | null>('cachewise.client', (stored) => CLIENTS.find((c) => c.id === stored)?.id ?? null);

/** The client the person chose, else `first` (null: not known yet), which is never stored, and the function that chooses one, for every Reopen control at once. */
export const useClient = <First extends Client | null>(first: First): [Client | First, (next: Client) => void] => [useSyncExternalStore(choice.subscribe, choice.get, () => null) ?? first, choice.set];
