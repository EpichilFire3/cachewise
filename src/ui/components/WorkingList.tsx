import type { Working } from '../lib/workingStore';

/** A working as a definition list: the figure is the term and each line of its working a definition. */
export function WorkingList({ items }: { items: Working[] }) {
  return (
    <dl className="working">
      {items.flatMap(({ figure, tip }, i) => [
        <dt key={`t${i}`}>{figure}</dt>,
        ...tip.split('\n').map((line, j) => <dd key={`d${i}-${j}`}>{line}</dd>),
      ])}
    </dl>
  );
}
