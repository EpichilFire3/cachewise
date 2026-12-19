import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { LiveCard } from '../../core/live';
import type { ContinueResponse, ReplayResponse, SessionDetailResponse, SessionsResponse, SettingsResponse } from '../../server/app';
import { apiGet, isNotFound } from '../lib/api';

const keys = {
  sessions: ['sessions'] as const,
  continue: ['continue'] as const,
  session: (id: string) => ['sessions', id] as const,
  replay: ['replay'] as const,
  settings: ['settings'] as const,
};

export const useSessions = () => useQuery({ queryKey: keys.sessions, queryFn: () => apiGet<SessionsResponse>('/api/sessions') });

export const useContinue = () => useQuery({ queryKey: keys.continue, queryFn: () => apiGet<ContinueResponse>('/api/continue') });

/**
 * Returns what the live state calls on each push: it refetches the Continue list only when a live card shows a last request the list does not hold.
 * The push comes every five seconds whether or not anything changed, so asking every time would refetch the list for nothing.
 */
export function useRefreshContinue(): (cards: LiveCard[]) => void {
  const queryClient = useQueryClient();
  return useCallback(
    (cards) => {
      const held = queryClient.getQueryData<ContinueResponse>(keys.continue);
      // With no list yet its own first fetch is under way, and asking again would restart it; with no logs there is nothing to compare.
      if (!held?.found) return;
      const lastOf = new Map(held.sessions.map((s) => [s.id, s.lastTs]));
      if (cards.some((card) => lastOf.get(card.sessionId) !== card.lastTs)) void queryClient.invalidateQueries({ queryKey: keys.continue });
    },
    [queryClient],
  );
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
