import { useEffect } from 'react';
import { useLiveStream } from './api/live';
import { routeTitle } from './lib/route';
import { useRoute } from './lib/useRoute';
import { Shell } from './Shell';

export function App() {
  const route = useRoute();
  const title = routeTitle(route);
  useLiveStream();
  useEffect(() => {
    document.title = title;
  }, [title]);

  return <Shell route={route} />;
}
