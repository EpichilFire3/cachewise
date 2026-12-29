import type { ReactNode } from 'react';

/** One screen's column: the page title above the panels, which are its children, because the title heads no single panel (Behaviour 35). `isPaired`: the panels stand two to a row where there is room. */
export function Column({ title, children, isPaired = false }: { title: string; children: ReactNode; isPaired?: boolean }) {
  return (
    <section className={isPaired ? 'pairs' : undefined}>
      <h1>{title}</h1>
      {children}
    </section>
  );
}
