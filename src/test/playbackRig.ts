import { createElement, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { vi } from 'vitest';
import { type PlaybackShape, usePlayback } from '../ui/lib/usePlayback';

// Runs usePlayback in a mounted component that draws nothing. The suite has no browser, so the parts of
// one React and the hook reach for are faked here: the window, a container that takes listeners and no
// children, the frame callback, matchMedia and the clock. React and the hook are the real ones. The
// window stays in place for the rest of the test file, because React reads it again after a test ends.

const FRAME = 16;

class NoFrame {}

// The members of the real DOM types that React reads. Every real element satisfies FakeContainer, so the
// compiler checks each faked member against the DOM when the container is narrowed to HTMLElement.
type Listens = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

interface FakePage extends Listens {
  nodeType: number;
  nodeName: string;
  activeElement: Element | null;
  body: HTMLElement | null;
}

interface FakeDocument extends FakePage {
  defaultView: { document: FakePage; HTMLIFrameElement: typeof NoFrame } | null;
}

interface FakeContainer extends Listens, Pick<HTMLElement, 'nodeType' | 'nodeName' | 'tagName' | 'namespaceURI' | 'textContent' | 'parentNode'> {
  ownerDocument: FakeDocument;
}

function fakeBrowser(reduced: boolean): HTMLElement {
  vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('HTMLIFrameElement', NoFrame);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), FRAME));
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: /prefers-reduced-motion\s*:\s*no-preference/.test(media) ? !reduced : reduced && /prefers-reduced-motion/.test(media),
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => true,
  }));
  const listens: Listens = { addEventListener: () => undefined, removeEventListener: () => undefined };
  const page: FakePage = { ...listens, nodeType: 9, nodeName: '#document', activeElement: null, body: null };
  const ownerDocument: FakeDocument = { ...page, defaultView: { document: page, HTMLIFrameElement: NoFrame } };
  const container: FakeContainer = {...listens, nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', textContent: '', parentNode: null, ownerDocument };
  return container as HTMLElement;
}

export interface Sample {
  ms: number;
  value: number;
}

export interface Rig {
  value: () => number;
  playing: () => boolean;
  toggle: () => void;
  pause: () => void;
  /** Runs the clock on frame by frame and returns the value after each frame, timed from this call. */
  run: (ms: number) => Sample[];
  unmount: () => void;
}

/** Without a `shape`, the hook's own default: the Guide's time away. */
export function mountPlayback({ start, max, reduced = false, shape }: { start: number; max: number; reduced?: boolean; shape?: PlaybackShape }): Rig {
  const root = createRoot(fakeBrowser(reduced));
  const seen: { value: number; playback: ReturnType<typeof usePlayback> }[] = [];
  function Probe(): null {
    const [value, setValue] = useState(start);
    seen.push({ value, playback: usePlayback(value, max, setValue, shape) });
    return null;
  }
  const latest = () => {
    const last = seen.at(-1);
    if (last === undefined) throw new Error('the component calling usePlayback did not render');
    return last;
  };
  flushSync(() => root.render(createElement(Probe)));
  return {
    value: () => latest().value,
    playing: () => latest().playback.playing,
    toggle: () => flushSync(() => latest().playback.toggle()),
    pause: () => flushSync(() => latest().playback.pause()),
    run: (ms) =>
      Array.from({ length: Math.ceil(ms / FRAME) }, (_, k) => {
        flushSync(() => {
          vi.advanceTimersByTime(FRAME);
        });
        return { ms: (k + 1) * FRAME, value: latest().value };
      }),
    unmount: () => flushSync(() => root.unmount()),
  };
}
