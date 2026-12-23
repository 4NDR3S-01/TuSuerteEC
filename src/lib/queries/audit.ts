import 'server-only';

import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { describeAudit } from '../ops/history';
import { pageRange, searchTerm, type Page } from './page';

/** Tipos de movimiento y los prefijos de acción que reúne cada uno */
export const AUDIT_FILTERS: Record<string, { label: string; prefixes: string[] }> = {
  todo: { label: 'Todo', prefixes: [] },
  sorteos: { label: 'Sorteos', prefixes: ['raffle.', 'live_event.'] },
  dinero: { label: 'Dinero', prefixes: ['payment.', 'refund.'] },
  ganadores: { label: 'Ganadores', prefixes: ['winner.'] },
  cuentas: { label: 'Cuentas', prefixes: ['user.', 'auth.'] },
  promocion: { label: 'Promoción', prefixes: ['discount.', 'plan.', 'referral.', 'settings.referral_update'] },
  ajustes: { label: 'Ajustes', prefixes: ['settings.', 'payment_method.', 'mail.'] },
};

export type AuditRow = { id: string; at: string; text: string; action: string; entityType: string; entityId: string | null; ip: string | null; data: unknown };

export async function loadAudit(params: { state?: string; q?: string; entity?: string; page: number }): Promise<Page<AuditRow>> {
  const q = searchTerm(params.q);
  const prefixes = AUDIT_FILTERS[params.state ?? 'todo']?.prefixes ?? [];
  // El registro no está enlazado a las cuentas: así sobrevive cuando una se elimina
  const actors = q ? (await prisma.profiles.findMany({ where: { full_name: { contains: q, mode: 'insensitive' } }, select: { id: true }, take: 1000 })).map((row) => row.id) : null;
  const where: Prisma.audit_logsWhereInput = {
    ...(prefixes.length > 0 ? { OR: prefixes.map((startsWith) => ({ action: { startsWith } })) } : {}),
    ...(actors ? { actor_id: { in: actors } } : {}),
    ...(params.entity ? { entity_id: params.entity } : {}),
  };
  const total = await prisma.audit_logs.count({ where });
  const { page, pages, skip, take } = pageRange(total, params.page);
  const logs = await prisma.audit_logs.findMany({ where, skip, take, orderBy: [{ created_at: 'desc' }, { id: 'asc' }] });
  const ids = Array.from(new Set(logs.flatMap((log) => log.actor_id ?? [])));
  const names = new Map((await prisma.profiles.findMany({ where: { id: { in: ids } }, select: { id: true, full_name: true } })).map((row) => [row.id, row.full_name]));
  return {
    rows: logs.map((log) => ({
      id: log.id, at: log.created_at.toISOString(), text: describeAudit(log, log.actor_id ? names.get(log.actor_id) ?? null : null),
      action: log.action, entityType: log.entity_type, entityId: log.entity_id, ip: log.ip, data: log.data,
    })),
    total, page, pages,
  };
}
