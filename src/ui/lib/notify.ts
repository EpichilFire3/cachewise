import type { Notice } from '../../core/live';
import { noticeText } from '../../core/wording';

type Permission = NotificationPermission | 'unsupported';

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
