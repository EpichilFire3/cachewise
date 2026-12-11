import type { Notice } from '../../core/live';
import { formatDayTime, formatMoney } from './format';

type Permission = NotificationPermission | 'unsupported';

export const currentPermission = (): Permission => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

export async function askPermission(): Promise<Permission> {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.requestPermission();
}

/** The browser notification of a fired notify: project, time left before cold, and the wake costs (Behaviour 31). Returns whether it was shown. */
export function showNotice(notice: Notice): boolean {
  if (currentPermission() !== 'granted') return false;
  const left = notice.expiresAt - notice.at;
  const warmth = left > 0 ? `${Math.ceil(left / 60_000)} min left before cold` : `cold since ${formatDayTime(notice.expiresAt)}`;
  const wake = notice.wake ? `wake now ${formatMoney(notice.wake.now, 2)}, after expiry ${formatMoney(notice.wake.cold, 2)}` : 'no price for this model';
  new Notification(notice.project, { body: `${warmth}\n${wake}` });
  return true;
}
