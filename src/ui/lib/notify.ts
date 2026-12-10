import type { Notice } from '../../core/live';
import { formatClock, formatWake } from './format';

type Permission = NotificationPermission | 'unsupported';

export const currentPermission = (): Permission => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

export async function askPermission(): Promise<Permission> {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.requestPermission();
}

/** The browser notification of a fired notify: project, time left before cold, and the wake costs (Behaviour 31). */
export function showNotice(notice: Notice): void {
  if (currentPermission() !== 'granted') return;
  const left = notice.expiresAt - notice.at;
  const warmth = left > 0 ? `${Math.ceil(left / 60_000)} min left before cold` : `cold since ${formatClock(notice.expiresAt)}`;
  const wake = notice.wake ? `wake now ${formatWake(notice.wake.now)}, after expiry ${formatWake(notice.wake.cold)}` : 'no price for this model';
  new Notification(notice.project, { body: `${warmth}\n${wake}` });
}
