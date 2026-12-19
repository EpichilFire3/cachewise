import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { ReplayResponse, SessionDetailResponse, SessionsResponse, SettingsResponse, WeekResponse } from '../../server/app';
import { apiGet, isNotFound } from '../lib/api';

const keys = {
  sessions: ['sessions'] as const,
  session: (id: string) => ['sessions', id] as const,
  replay: ['replay'] as const,
  week: ['week'] as const,
  settings: ['settings'] as const,
};

export const useSessions = () => useQuery({ queryKey: keys.sessions, queryFn: () => apiGet<SessionsResponse>('/api/sessions') });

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
