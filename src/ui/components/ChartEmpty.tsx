import { routeFragment } from '../lib/route';

/** What a chart shows when the history gives it nothing to draw: what that means and where to read more. */
export function ChartEmpty() {
  return (
    <p className="empty">
      Nothing to draw yet. A chart fills in as Claude Code runs sessions on a model that has a price; the <a href={routeFragment({ name: 'guide', section: 'how' })}>Guide</a> explains what the charts show.
    </p>
  );
}
