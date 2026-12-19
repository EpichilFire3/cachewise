import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import type { LiveCard } from '../../core/live';
import type { MarksRequest, MarksResponse } from '../../core/marks';
import type { ContinueResponse, ReplayResponse, SessionDetailResponse, SessionsResponse, SettingsResponse, WeekResponse } from '../../server/app';
import { apiGet, apiSend, isNotFound } from '../lib/api';

const keys = {
  sessions: ['sessions'] as const,
  continue: ['continue'] as const,
  session: (id: string) => ['sessions', id] as const,
  replay: ['replay'] as const,
  week: ['week'] as const,
  settings: ['settings'] as const,
};

export const useSessions = () => useQuery({ queryKey: keys.sessions, queryFn: () => apiGet<SessionsResponse>('/api/sessions') });

export const useContinue = () => useQuery({ queryKey: keys.continue, queryFn: () => apiGet<ContinueResponse>('/api/continue') });

/**
 * Returns what the live state calls on each push: it refetches the Continue list only when a live card shows a last request the list does not hold and nothing has asked for it yet.
 * The push comes every five seconds whether or not anything changed, so asking every time would refetch the list for nothing.
 */
export function useRefreshContinue(): (cards: LiveCard[]) => void {
  const queryClient = useQueryClient();
  const askedFor = useRef(new Map<string, number>());
  return useCallback(
    (cards) => {
      const state = queryClient.getQueryState<ContinueResponse>(keys.continue);
      // Screen never opened, or its first fetch is under way and asking again would restart it.
      if (!state || (state.data === undefined && state.fetchStatus === 'fetching')) return;
      // An empty list (no logs found, or a first load that failed) holds no last request, so any live card is new to it.
      const heldLastTs = new Map((state.data?.sessions ?? []).map((s) => [s.id, s.lastTs]));
      const isNew = (card: LiveCard) => heldLastTs.get(card.sessionId) !== card.lastTs && askedFor.current.get(card.sessionId) !== card.lastTs;
      if (!cards.some(isNew)) return;
      askedFor.current = new Map(cards.map((card) => [card.sessionId, card.lastTs]));
      void queryClient.invalidateQueries({ queryKey: keys.continue });
    },
    [queryClient],
  );
}

/** One save of a mark. Each caller owns its own pending and error state, so a failed press shows beside the button that was pressed; it resolves once the cards and the table's rows are fetched again. */
export function useChangeMarks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: MarksRequest) => apiSend<MarksResponse>('PUT', '/api/marks', request),
    // Exact: a session's own page, which shares the prefix, carries no marks.
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: keys.sessions, exact: true }), queryClient.invalidateQueries({ queryKey: keys.continue })]),
  });
}

const DEFAULT_RETRIES = 3;

// A 404 says the session does not exist; asking again only delays the screen that says so.
export const useSession = (id: string) =>
  useQuery({
    queryKey: keys.session(id),
    queryFn: () => apiGet<SessionDetailResponse>(`/api/sessions/${encodeURIComponent(id)}`),
    retry: (failureCount, error) => failureCount < DEFAULT_RETRIES && !isNotFound(error),
  });

export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: () => apiGet<SettingsResponse>('/api/settings') });

export const useWeek = () => useQuery({ queryKey: keys.week, queryFn: () => apiGet<WeekResponse>('/api/week') });

export const useReplay = () => useQuery({ queryKey: keys.replay, queryFn: () => apiGet<ReplayResponse>('/api/replay') });

/** Refetches the session list and every session's detail, which carries its hook-log entries. */
export function useRefreshSessions(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(() => queryClient.invalidateQueries({ queryKey: keys.sessions }), [queryClient]);
}

/** Refetches what the hook's timing changes: the replay's hook table and the line on Settings. */
export function useRefreshHookReplay(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: keys.replay }), queryClient.invalidateQueries({ queryKey: keys.settings })]);
  }, [queryClient]);
}
