'use server';

import { checkAfterVisit } from '../../worker/on-demand';
import { getCurrentUser } from '../auth/get-user';
import { can } from '../auth/roles';
import { prisma } from '../db';
import { loadInbox, type InboxItem } from '../ops/inbox';

export type InboxSummary = { items: InboxItem[]; total: number; workerDown: boolean; /** Contadores del menú */ counts: { payments: number; winners: number; refunds: number } };

/** Pendientes para la campana y el menú del equipo: la misma fuente que la bandeja de «Hoy» */
export async function getInbox(): Promise<InboxSummary> {
  const user = await getCurrentUser();
  if (!user || !can(user.role, 'staff_panel.access')) return { items: [], total: 0, workerDown: false, counts: { payments: 0, winners: 0, refunds: 0 } };
  checkAfterVisit();
  const [{ items, total }, payments] = await Promise.all([
    loadInbox(user, new Date()),
    // Nadie revisa su propio pago
    prisma.payment_transactions.count({ where: { status: 'pending', user_id: { not: user.id } } }),
  ]);
  const having = (...kinds: string[]) => items.filter((item) => kinds.includes(item.id.split(':')[0])).length;
  return { items, total, workerDown: items.some((item) => item.id === 'worker'), counts: { payments, winners: having('deliver', 'unreached', 'contact'), refunds: having('refund') } };
}
