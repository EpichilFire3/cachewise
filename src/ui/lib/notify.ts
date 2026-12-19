import { sessionFragment } from '../../core/focus';
import type { Notice, RewriteAlert } from '../../core/live';
import { noticeText } from '../../core/wording';

export type Permission = NotificationPermission | 'unsupported';

export const currentPermission = (): Permission => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

export async function askPermission(): Promise<Permission> {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.requestPermission();
}

/** The browser notification of a fired notify (Behaviour 17). Returns whether it was shown. */
export function showNotice(notice: Notice): boolean {
  if (currentPermission() !== 'granted') return false;
  const { title, body } = noticeText(notice);
  new Notification(title, { body });
  return true;
}

/** The browser notification of a rewrite alert; its tag makes a session's newer alert replace its older, and a click opens the session's page. Returns whether it was shown. */
export function showAlert(alert: RewriteAlert): boolean {
  if (currentPermission() !== 'granted') return false;
  const shown = new Notification(alert.title, { body: alert.body, tag: `rewrite-alert:${alert.sessionId}` });
  shown.onclick = () => {
    window.focus();
    window.location.hash = sessionFragment(alert.sessionId);
    shown.close();
  };
  return true;
}
