import type { ReactNode } from 'react';

/** One screen's column: the page title above the panels, which are its children, because the title heads no single panel (Behaviour 35). */
export function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h1>{title}</h1>
      {children}
    </section>
  );
}
