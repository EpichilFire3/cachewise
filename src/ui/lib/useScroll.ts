import { useEffect, useLayoutEffect, useState } from 'react';
import { parseRoute, screenOf, sectionIdOf } from './route';
import { useFragment } from './useRoute';

/** What a person scrolls or moves about with; pointerdown includes a press on the scrollbar. */
const ACTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** The tab's store of the positions. An entry keeps its number through a reload or a visit to another site, so its position has to as well. */
const STORE = 'cachewise.scroll';

function storedPositions(): Map<number, number> {
  try {
    return new Map(JSON.parse(sessionStorage.getItem(STORE) ?? '[]') as [number, number][]);
  } catch {
    // Storage that refuses the read leaves this document with its own positions only.
    return new Map();
  }
}

/** Runs `place` now and again each time the page changes height, as what a screen loads arrives, until it reports it is done or the person acts. */
function hold(place: () => boolean): () => void {
  if (place() || typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(() => {
    if (place()) stop();
  });
  const stop = () => {
    observer.disconnect();
    for (const type of ACTS) document.removeEventListener(type, stop);
  };
  observer.observe(document.body);
  for (const type of ACTS) document.addEventListener(type, stop, { passive: true });
  return stop;
}

/** Scrolls back to `top`, as soon as the page is tall enough for it. */
const returnTo = (top: number) =>
  hold(() => {
    window.scrollTo(0, top);
    return Math.abs(window.scrollY - top) < 1;
  });

/** Where each history entry was left, and where the page goes when an address becomes a screen. */
function createScroller() {
  const positions = storedPositions();
  let entry = 0;
  let shown: { fragment: string; screen: string } | null = null;
  let release: () => void = () => undefined;

  return {
    remember: () => {
      positions.set(entry, window.scrollY);
    },
    store: () => {
      try {
        sessionStorage.setItem(STORE, JSON.stringify([...positions]));
      } catch {
        // Storage that refuses the write costs only the positions after a reload.
      }
    },
    isShowing: (fragment: string) => shown?.fragment === fragment,
    release: () => release(),
    arrive(fragment: string) {
      release();
      release = () => undefined;
      const route = parseRoute(fragment);
      const screen = screenOf(route);
      // The same address again is a screen opened anew; another address of the same screen (a scene, a tab) is not.
      const isSameScreen = shown !== null && shown.screen === screen && shown.fragment !== fragment;
      shown = { fragment, screen };
      const before = positions.get(entry);
      // An entry that carries a number has been shown before: the person came by Back or Forward. Chromium keeps the number
      // when a link names the address already shown, so the entry on screen is not one come back to.
      const known = (history.state as { entry?: number } | null)?.entry;
      const left = known === undefined || known === entry ? undefined : positions.get(known);
      entry = known ?? Math.random();
      if (known === undefined) history.replaceState({ entry }, '');
      const section = sectionIdOf(route);
      if (left !== undefined) {
        release = returnTo(left);
      } else if (section !== null) {
        release = hold(() => {
          const title = document.getElementById(section);
          (title?.closest('.panel') ?? title)?.scrollIntoView();
          return false;
        });
      } else {
        if (!isSameScreen) window.scrollTo(0, 0);
        // A tab still loading is shorter than the one left, which would pull the page up.
        else if (before !== undefined) release = returnTo(before);
        // An entry never scrolled sends no scroll event, and Back has to find it too.
        positions.set(entry, window.scrollY);
      }
    },
  };
}

/** A screen opened by a link, the rail or a typed address is shown from its top, one naming a section with the section there, and Back and Forward restore where the entry was left. A screen that focuses its section's title passes preventScroll, or the focus would undo the restoring. */
export function useScroll(): void {
  const fragment = useFragment();
  const [scroller] = useState(createScroller);

  // The browser restores before the screen of the entry is drawn, so the restoring is done here.
  useLayoutEffect(() => {
    history.scrollRestoration = 'manual';
    scroller.arrive(fragment);
  }, [scroller, fragment]);

  useEffect(() => {
    // A link to the address already shown changes no fragment, so nothing above runs for it.
    const again = () => {
      if (scroller.isShowing(window.location.hash)) scroller.arrive(window.location.hash);
    };
    window.addEventListener('scroll', scroller.remember, { passive: true });
    window.addEventListener('popstate', again);
    window.addEventListener('pagehide', scroller.store);
    return () => {
      window.removeEventListener('scroll', scroller.remember);
      window.removeEventListener('popstate', again);
      window.removeEventListener('pagehide', scroller.store);
      scroller.release();
    };
  }, [scroller]);
}
