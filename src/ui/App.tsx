import { useEffect } from 'react';
import { useLiveStream } from './api/live';
import { routeTitle } from './lib/route';
import { useRoute } from './lib/useRoute';
import { useScroll } from './lib/useScroll';
import { Shell } from './Shell';

export function App() {
  const route = useRoute();
  const title = routeTitle(route);
  useLiveStream();
  useScroll();
  useEffect(() => {
    // A session's page is titled by its name, which only that page has loaded.
    if (route.name !== 'session') document.title = title;
  }, [route.name, title]);

  return <Shell route={route} />;
}
