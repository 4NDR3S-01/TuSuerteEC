'use server';

import { getCurrentUser } from '../auth/get-user';
import { can } from '../auth/roles';
import { loadInbox, type InboxItem } from '../ops/inbox';

/** Pendientes para la campana del equipo: la misma fuente que la bandeja de «Hoy» */
export async function getInbox(): Promise<{ items: InboxItem[]; total: number; workerDown: boolean }> {
  const user = await getCurrentUser();
  if (!user || !can(user.role, 'staff_panel.access')) return { items: [], total: 0, workerDown: false };
  const { items, total } = await loadInbox(user, new Date());
  return { items, total, workerDown: items.some((item) => item.id === 'worker') };
}
