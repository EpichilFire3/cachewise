import { useSyncExternalStore } from 'react';
import { storedChoice } from './storedChoice';

type CodeTab = 'posix' | 'windows';

/** The stored tab, and with none the browser's platform. */
const choice = storedChoice<CodeTab>('cachewise.codeTab', (stored) => {
  if (stored === 'posix' || stored === 'windows') return stored;
  return navigator.userAgent.includes('Windows') ? 'windows' : 'posix';
});

/** The operating system whose text the code blocks show, and the function that chooses it for every code block at once. */
export const useCodeTab = (): [CodeTab, (next: CodeTab) => void] => [useSyncExternalStore(choice.subscribe, choice.get, () => 'posix'), choice.set];
