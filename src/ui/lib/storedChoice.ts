/**
 * A choice kept in browser storage under one key, shared by everything on the page that reads it. `read` turns what is stored into
 * the choice; it gets null for nothing stored and for storage that refuses a read. A refused write leaves the choice set for the open page.
 */
export function storedChoice<T>(key: string, read: (stored: string | null) => T) {
  const listeners = new Set<() => void>();
  // Undefined until a render or a subscription reads it, so each page load reads storage once.
  let choice: T | undefined;

  function readStored(): T {
    try {
      return read(localStorage.getItem(key));
    } catch {
      return read(null);
    }
  }

  return {
    get: (): T => (choice === undefined ? (choice = readStored()) : choice),
    set(next: T & string): void {
      choice = next;
      try {
        localStorage.setItem(key, next);
      } catch {
        // The page keeps the choice it was just given.
      }
      listeners.forEach((notify) => notify());
    },
    subscribe(onChange: () => void): () => void {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
        if (listeners.size === 0) choice = undefined;
      };
    },
  };
}
