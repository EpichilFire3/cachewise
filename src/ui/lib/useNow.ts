import { useSyncExternalStore } from 'react';

// The clock the client snapshot returns, kept stable between ticks. Null until a
// render or a subscription reads it, so no render sees a clock older than itself.
let now: number | null = null;

function subscribe(onChange: () => void): () => void {
  now = Date.now();
  const timer = setInterval(() => {
    now = Date.now();
    onChange();
  }, 1000);
  return () => {
    clearInterval(timer);
    now = null;
  };
}

const getSnapshot = (): number => (now ??= Date.now());
const getServerSnapshot = (): number => Date.now();

/** The time, ticking every second, for countdowns. */
export const useNow = (): number => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
