import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import type { ReplayResponse, WeekResponse } from '../server/app';
import { Home } from '../ui/screens/Home';
import { replayOf, weekOfHome } from './homeRig';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';

// Home rendered to markup with its three queries seeded and nothing connected. Apart from homeRig.ts, whose callers load
// the screens afresh on the fake page. Callers restore real timers.

export function homeOver(replay: ReplayResponse = replayOf(), week: WeekResponse = weekOfHome({}, replay.found)): string {
  const data: [QueryKey, unknown][] = [
    [['live'], liveResponse([])],
    [['replay'], replay],
    [['week'], week],
  ];
  return renderSeeded(data, createElement(Home, {}), NOW);
}
