import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { can } from '../auth/roles';
import { inProgress } from '../payments/purchase';
import { isExcluded } from './exclude';
import { concurrentLimit, currentPeriod, inForce } from '../subscriptions/terms';

type Tx = Prisma.TransactionClient;

/** Boletos que la persona ya tiene más los de compras en curso: juntos ocupan su máximo */
export async function ticketsHeldOrPending(tx: Tx | typeof prisma, raffleId: string, userId: string) {
  const [entries, pending] = await Promise.all([
    tx.raffle_entries.count({ where: { raffle_id: raffleId, user_id: userId, voided: false } }),
    tx.payment_transactions.findMany({
      where: { raffle_id: raffleId, user_id: userId, transaction_type: 'raffle_ticket', ...inProgress(new Date()) },
      select: { metadata: true },
    }),
  ]);
  const pendingTickets = pending.reduce((sum, row) => sum + (Number((row.metadata as { tickets_requested?: number } | null)?.tickets_requested) || 1), 0);
  return { entries, pendingTickets, pendingRequests: pending.length };
}

export type EntrySource = 'manual_purchase' | 'subscription';

type CreateEntryParams = {
  raffleId: string;
  userId: string;
  entrySource: EntrySource;
  subscriptionId?: string | null;
  paymentTransactionId?: string | null;
};

/**
 * Crea una participación en un sorteo de forma segura (reemplaza la RPC `create_raffle_entry_safe`).
 * Bloquea la fila del sorteo para que dos compras simultáneas no generen el mismo número de boleto
 * ni superen el límite de participaciones por usuario.
 */
export async function createRaffleEntrySafe(tx: Tx, params: CreateEntryParams) {
  const [raffle] = await tx.$queryRaw<Array<{ id: string; status: string; max_entries_per_user: number | null }>>`
    SELECT id, status, max_entries_per_user FROM raffles WHERE id = ${params.raffleId}::uuid FOR UPDATE
  `;


  if (!raffle) {
    throw new Error('Sorteo no encontrado');
  }

  // Durante la revisión todavía se emiten los boletos de pagos enviados a tiempo
  const accepts = raffle.status === 'active' || (raffle.status === 'verifying' && params.entrySource === 'manual_purchase');
  if (!accepts) {
    throw new Error('El sorteo no está activo');
  }
  if (await isExcluded(tx, params.raffleId, params.userId)) {
    throw new Error('la persona fue excluida de este sorteo. Rechaza el pago e indica si el dinero llegó para crear la devolución');
  }

  if (raffle.max_entries_per_user) {
    const userEntries = await tx.raffle_entries.count({
      where: { raffle_id: params.raffleId, user_id: params.userId, voided: false },
    });
    if (userEntries >= raffle.max_entries_per_user) {
      throw new Error(`Alcanzaste el máximo de ${raffle.max_entries_per_user} participaciones para este sorteo`);
    }
  }

  // Siguiente número correlativo (usar el máximo y no el conteo evita choques si se borra una fila)
  const [{ max }] = await tx.$queryRaw<Array<{ max: number | null }>>`
    SELECT MAX(ticket_number::int) AS max FROM raffle_entries WHERE raffle_id = ${params.raffleId}::uuid
  `;
  const ticketNumber = String(Number(max ?? 0) + 1).padStart(6, '0');

  return tx.raffle_entries.create({
    data: {
      raffle_id: params.raffleId,
      user_id: params.userId,
      entry_source: params.entrySource,
      subscription_id: params.subscriptionId ?? null,
      payment_transaction_id: params.paymentTransactionId ?? null,
      ticket_number: ticketNumber,
    },
  });
}

/** Crea `count` boletos para un usuario dentro de una sola transacción */
export async function createRaffleEntries(tx: Tx, params: CreateEntryParams & { count: number }) {
  const entries = [];
  for (let i = 0; i < params.count; i += 1) {
    entries.push(await createRaffleEntrySafe(tx, params));
  }
  return entries;
}

function activeSubscriptionWhere(now = new Date()): Prisma.subscriptionsWhereInput {
  return inForce(now);
}

/**
 * Inscribe automáticamente una suscripción activa en los sorteos activos que aceptan suscriptores.
 * Respeta los sorteos a la vez que permite lo comprado y no duplica la participación por suscripción.
 */
export async function enrollSubscriptionInActiveRaffles(subscriptionId: string) {
  const subscription = await prisma.subscriptions.findFirst({
    where: { id: subscriptionId, ...activeSubscriptionWhere() },
    include: { plans: { select: { max_concurrent_raffles: true } }, periods: currentPeriod(new Date()) },
  });

  if (!subscription) return 0;

  const raffles = await prisma.raffles.findMany({
    where: {
      status: 'active',
      entry_mode: { not: 'tickets_only' },
      draw_date: { gt: new Date() },
      OR: [{ end_date: null }, { end_date: { gt: new Date() } }],
    },
    orderBy: { draw_date: 'asc' },
    select: { id: true },
  });

  let enrolled = 0;

  for (const raffle of raffles) {
    const created = await enrollUserInRaffle(raffle.id, subscription.user_id, subscription.id, concurrentLimit(subscription));
    if (created) enrolled += 1;
  }

  return enrolled;
}

/** Inscribe a todos los suscriptores activos en un sorteo recién activado */
export async function enrollActiveSubscribersInRaffle(raffleId: string) {
  const raffle = await prisma.raffles.findUnique({ where: { id: raffleId }, select: { status: true, entry_mode: true, end_date: true } });
  if (!raffle || raffle.status !== 'active' || raffle.entry_mode === 'tickets_only') return 0;
  if (raffle.end_date && raffle.end_date <= new Date()) return 0;

  const subscriptions = await prisma.subscriptions.findMany({
    where: activeSubscriptionWhere(),
    include: { plans: { select: { max_concurrent_raffles: true } }, periods: currentPeriod(new Date()) },
    orderBy: { created_at: 'asc' },
  });

  let enrolled = 0;
  const seenUsers = new Set<string>();

  for (const subscription of subscriptions) {
    // Un usuario con varias suscripciones activas solo recibe una participación automática
    if (seenUsers.has(subscription.user_id)) continue;
    seenUsers.add(subscription.user_id);

    const created = await enrollUserInRaffle(raffleId, subscription.user_id, subscription.id, concurrentLimit(subscription));
    if (created) enrolled += 1;
  }

  return enrolled;
}

/**
 * Inscribe a los suscriptores que tienen un cupo libre (por ejemplo, porque terminó otro sorteo).
 * La consulta descarta a quienes ya participan o llegaron a su límite, para no reintentarlos en cada ciclo.
 */
export async function enrollPendingSubscribers(now: Date): Promise<void> {
  const pending = await prisma.$queryRaw<Array<{ raffle_id: string; user_id: string; subscription_id: string; max_concurrent: number | null }>>`
    WITH subscribers AS (
      SELECT DISTINCT ON (s.user_id) s.user_id, s.id AS subscription_id,
        CASE WHEN period.found THEN period.max_concurrent_raffles ELSE p.max_concurrent_raffles END AS max_concurrent,
        (SELECT COUNT(*) FROM raffle_entries e JOIN raffles r ON r.id = e.raffle_id
          WHERE e.user_id = s.user_id AND e.entry_source = 'subscription' AND NOT e.voided AND r.status IN ('active', 'verifying')) AS taken
      FROM subscriptions s
      JOIN users u ON u.id = s.user_id AND u.suspended_at IS NULL
      JOIN profiles person ON person.id = s.user_id AND person.role = 'participant'
      LEFT JOIN plans p ON p.id = s.plan_id
      LEFT JOIN LATERAL (
        SELECT true AS found, sp.max_concurrent_raffles FROM subscription_periods sp
        WHERE sp.subscription_id = s.id AND sp.starts_at <= ${now} AND sp.ends_at > ${now}
        ORDER BY sp.starts_at DESC LIMIT 1
      ) period ON true
      WHERE s.status = 'active' AND s.current_period_end > ${now}
      ORDER BY s.user_id, s.current_period_end DESC
    )
    SELECT r.id AS raffle_id, s.user_id, s.subscription_id, s.max_concurrent
    FROM subscribers s
    CROSS JOIN raffles r
    WHERE r.status = 'active' AND r.entry_mode <> 'tickets_only' AND r.automation_paused_at IS NULL
      AND r.draw_date > ${now} AND (r.end_date IS NULL OR r.end_date > ${now})
      AND (COALESCE(s.max_concurrent, 0) <= 0 OR s.taken < s.max_concurrent)
      AND NOT EXISTS (SELECT 1 FROM raffle_entries e WHERE e.raffle_id = r.id AND e.user_id = s.user_id AND NOT e.voided AND (e.entry_source = 'subscription' OR e.excluded_at IS NOT NULL))
      AND (COALESCE(r.max_entries_per_user, 0) <= 0
        OR (SELECT COUNT(*) FROM raffle_entries e WHERE e.raffle_id = r.id AND e.user_id = s.user_id AND NOT e.voided) < r.max_entries_per_user)
    ORDER BY r.draw_date, r.id, s.user_id
  `;
  // Cada inscripción vuelve a comprobar los límites dentro de su transacción
  for (const row of pending) await enrollUserInRaffle(row.raffle_id, row.user_id, row.subscription_id, row.max_concurrent);
}

async function enrollUserInRaffle(raffleId: string, userId: string, subscriptionId: string, maxConcurrent: number | null) {
  try {
    return await prisma.$transaction(async (tx) => {
      // Serializa inscripciones simultáneas del mismo usuario (límite de sorteos simultáneos)
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`enroll:${userId}`}))`;
      // El equipo no participa, aunque conserve un plan
      const person = await tx.profiles.findUnique({ where: { id: userId }, select: { role: true } });
      if (!can(person?.role, 'raffles.participate')) return false;
      const alreadyEnrolled = await tx.raffle_entries.count({
        where: { raffle_id: raffleId, user_id: userId, entry_source: 'subscription', voided: false },
      });
      if (alreadyEnrolled > 0) return false;

      if (maxConcurrent && maxConcurrent > 0) {
        const concurrent = await tx.raffle_entries.count({
          where: { user_id: userId, entry_source: 'subscription', voided: false, raffles: { status: { in: ['active', 'verifying'] } } },
        });
        if (concurrent >= maxConcurrent) return false;
      }

      // Con el sorteo bloqueado no puede entrar una compra entre la cuenta y la inscripción
      const [raffle] = await tx.$queryRaw<Array<{ max: number | null }>>`SELECT max_entries_per_user AS max FROM raffles WHERE id = ${raffleId}::uuid FOR UPDATE`;
      if (raffle?.max) {
        const held = await ticketsHeldOrPending(tx, raffleId, userId);
        if (held.entries + held.pendingTickets >= raffle.max) return false;
      }

      await createRaffleEntrySafe(tx, { raffleId, userId, entrySource: 'subscription', subscriptionId });
      return true;
    });
  } catch (error) {
    // Por ejemplo, si el usuario ya alcanzó el máximo de participaciones del sorteo
    console.warn('[enrollUserInRaffle] no se pudo inscribir', { raffleId, userId, error: (error as Error).message });
    return false;
  }
}
