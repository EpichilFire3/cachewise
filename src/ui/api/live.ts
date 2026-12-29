import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { Notice, RewriteAlert } from '../../core/live';
import type { PlanUsage } from '../../core/planUsage';
import type { LiveResponse } from '../../server/liveRoutes';
import type { LiveSettings, SettingsPatch } from '../../server/liveSettings';
import type { WindowsStatus } from '../../server/windowsNotify';
import { apiGet, apiSend } from '../lib/api';
import { showAlert, showNotice } from '../lib/notify';
import { useRefreshContinue, useRefreshHookReplay, useRefreshSessions } from './history';

const keys = { live: ['live'] as const, windows: ['live', 'windows'] as const };

/** Only the live state: the Windows status sits under the same prefix, and asking for it starts Windows PowerShell, so a saved setting must not. */
const invalidateLive = (queryClient: QueryClient) => queryClient.invalidateQueries({ queryKey: keys.live, exact: true });

export const useLive = () => useQuery({ queryKey: keys.live, queryFn: () => apiGet<LiveResponse>('/api/live') });

/** Whether Windows notifications can be sent from the server and what has been written for them; asked again each time Settings opens. */
export const useWindowsStatus = () => useQuery({ queryKey: keys.windows, queryFn: () => apiGet<WindowsStatus>('/api/live/windows') });

const RECONNECT_MS = 2000;

/** Keeps the live query current from the server's event stream and shows each fired notify and rewrite alert; reconnects when the stream drops. */
export function useLiveStream(): void {
  const queryClient = useQueryClient();
  const refreshSessions = useRefreshSessions();
  const refreshContinue = useRefreshContinue();
  // The server records a fire as delivered only when a tab says it showed the notification.
  const { mutate: reportNotice } = useMutation({
    mutationFn: (report: { sessionId: string; shown: boolean }) => apiSend<{ ok: true }>('POST', '/api/live/notified', report),
    onSettled: () => refreshSessions(),
  });
  const { mutate: reportAlert } = useMutation({
    mutationFn: (report: { sessionId: string; shown: boolean }) => apiSend<{ ok: true }>('POST', '/api/live/alerted', report),
  });
  useEffect(() => {
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      source = new EventSource('/api/live/events');
      source.addEventListener('live', (e) => {
        const snapshot = JSON.parse((e as MessageEvent<string>).data) as Omit<LiveResponse, 'hookSnippet' | 'hookSnippetPowerShell' | 'statusLineSnippet'>;
        // The first fetch carries the snippets the stream does not; until it lands there is nothing to merge into.
        queryClient.setQueryData(keys.live, (old?: LiveResponse) => old && { ...old, ...snapshot });
        refreshContinue(snapshot.cards);
      });
      source.addEventListener('notify', (e) => {
        const notice = JSON.parse((e as MessageEvent<string>).data) as Notice;
        reportNotice({ sessionId: notice.sessionId, shown: showNotice(notice) });
      });
      source.addEventListener('alert', (e) => {
        const alert = JSON.parse((e as MessageEvent<string>).data) as RewriteAlert;
        reportAlert({ sessionId: alert.sessionId, shown: showAlert(alert) });
      });
      source.onerror = () => {
        if (source?.readyState === EventSource.CLOSED) retry = setTimeout(open, RECONNECT_MS);
      };
    };
    open();
    return () => {
      clearTimeout(retry);
      source?.close();
    };
  }, [queryClient, refreshContinue, reportAlert, reportNotice]);
}

export function useUpdateLiveSettings() {
  const queryClient = useQueryClient();
  const refreshHookReplay = useRefreshHookReplay();
  return useMutation({
    mutationFn: (patch: SettingsPatch) => apiSend<LiveSettings>('PUT', '/api/live/settings', patch),
    onSuccess: () => Promise.all([invalidateLive(queryClient), refreshHookReplay()]),
  });
}

export function useCancelNotify() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => apiSend<{ ok: true }>('POST', '/api/live/cancel', { sessionId }),
    onSuccess: () => invalidateLive(queryClient),
  });
}

/** Runs the check on the server; the answer stays with the component that pressed, never in the query cache's live state. */
export const useCheckPlanUsage = () => useMutation({ mutationFn: () => apiSend<PlanUsage>('POST', '/api/live/plan-usage', {}) });
