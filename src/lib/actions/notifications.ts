'use server';

import { prisma } from '../db';
import { requireAuth } from '../auth/get-user';

export async function getMyUnreadNotificationsCount() {
  const user = await requireAuth();
  return prisma.notifications.count({ where: { user_id: user.id, read: false } });
}

export async function markNotificationsAsRead(notificationIds: string[] | 'all') {
  const user = await requireAuth();
  const which = notificationIds === 'all' ? {} : { id: { in: (Array.isArray(notificationIds) ? notificationIds : []).map(String).slice(0, 200) } };
  await prisma.notifications.updateMany({
    where: { ...which, user_id: user.id, read: false },
    data: { read: true },
  });
}

export async function deleteNotification(notificationId: string) {
  const user = await requireAuth();
  await prisma.notifications.deleteMany({ where: { id: String(notificationId), user_id: user.id } });
}
