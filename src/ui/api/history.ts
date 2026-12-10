import { useQuery } from '@tanstack/react-query';
import type { SessionView } from '../../core/sessions';
import type { ReplayResponse, SessionsResponse, SettingsResponse } from '../../server/app';
import { apiGet } from '../lib/api';

const keys = {
  sessions: ['sessions'] as const,
  session: (id: string) => ['sessions', id] as const,
  replay: ['replay'] as const,
  settings: ['settings'] as const,
};

export const useSessions = () => useQuery({ queryKey: keys.sessions, queryFn: () => apiGet<SessionsResponse>('/api/sessions') });

export const useSession = (id: string) =>
  useQuery({ queryKey: keys.session(id), queryFn: () => apiGet<SessionView>(`/api/sessions/${encodeURIComponent(id)}`) });

export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: () => apiGet<SettingsResponse>('/api/settings') });

export const useReplay = () => useQuery({ queryKey: keys.replay, queryFn: () => apiGet<ReplayResponse>('/api/replay') });
