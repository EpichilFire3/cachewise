import { routeFragment } from '../lib/route';

/** The one line a screen with a dollar figure says about its figures, once. */
export function CostsNote() {
  return (
    <small className="block">
      Costs are estimates at API prices. <a href={routeFragment({ name: 'settings', section: 'prices' })}>How costs are estimated</a>
    </small>
  );
}
