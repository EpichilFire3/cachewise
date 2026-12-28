import { useSyncExternalStore } from 'react';

export type CodeTab = 'posix' | 'windows';

const KEY = 'cachewise.codeTab';
const listeners = new Set<() => void>();
// Null until a render or a subscription reads it, so each page load reads storage once.
let tab: CodeTab | null = null;

/** The stored tab, and with none (or storage that refuses a read) the browser's platform. */
function readStored(): CodeTab {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'posix' || stored === 'windows') return stored;
  } catch {
    // The platform decides.
  }
  return navigator.userAgent.includes('Windows') ? 'windows' : 'posix';
}

/** Changes the tab of every code block at once and keeps it for the next visit; a refused write leaves it set for the open page. */
function setCodeTab(next: CodeTab): void {
  tab = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // The page keeps the tab it was just given.
  }
  listeners.forEach((notify) => notify());
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) tab = null;
  };
}

const getSnapshot = (): CodeTab => (tab ??= readStored());

/** The operating system whose text the code blocks show, and the function that chooses it. */
export const useCodeTab = (): [CodeTab, (next: CodeTab) => void] => [useSyncExternalStore(subscribe, getSnapshot, () => 'posix'), setCodeTab];
