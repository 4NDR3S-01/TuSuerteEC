import { Prisma } from '@prisma/client';
import { BALANCE_METHOD_ID } from '../balance/method';
import { prisma } from '../db';
import { plural } from '../format';
import { notifyTeam } from '../notify';
import { RECEIVED_CENTS, REFUND_CENTS } from '../payments/totals';

/** Comprobación diaria: lo recibido, lo devuelto y lo entregado deben cuadrar en cada pago */

const DAY_MS = 86_400_000;
const SHOWN = 50;

export type MoneyProblem = { paymentId: string | null; /** Problema del saldo de una persona, no de un pago */ userId?: string; text: string };

const CHECKS: Array<{ text: string; where: Prisma.Sql }> = [
  {
    text: 'Se devolvió o se va a devolver más de lo que llegó',
    where: Prisma.sql`COALESCE((SELECT SUM(${REFUND_CENTS}) FROM refunds r WHERE r.transaction_id = p.id AND r.status <> 'dismissed'), 0) >
      CASE WHEN p.status IN ('approved', 'completed') OR p.money_received THEN ${RECEIVED_CENTS} ELSE 0 END`,
  },
  {
    text: 'Tiene boletos en juego pero no está aprobado',
    where: Prisma.sql`p.status NOT IN ('approved', 'completed') AND EXISTS (SELECT 1 FROM raffle_entries e WHERE e.payment_transaction_id = p.id AND e.excluded_at IS NULL)`,
  },
  {
    // `tickets_issued` se guarda al aprobar: los pagos anteriores no lo tienen y no se comparan
    text: 'El número de boletos no es el que se emitió al aprobar',
    where: Prisma.sql`p.status IN ('approved', 'completed') AND p.metadata ? 'tickets_issued'
      AND (SELECT COUNT(*) FROM raffle_entries e WHERE e.payment_transaction_id = p.id AND NOT e.voided) <> (p.metadata->>'tickets_issued')::int`,
  },
  {
    text: 'El total no coincide con el precio menos el descuento',
    where: Prisma.sql`p.subtotal IS NOT NULL AND ROUND(p.subtotal::numeric * 100) - ROUND(p.discount_amount::numeric * 100) <> ROUND(p.amount::numeric * 100)`,
  },
  {
    text: 'Usó un código de descuento sin estar aprobado ni en curso',
    where: Prisma.sql`p.status IN ('rejected', 'expired', 'canceled') AND EXISTS (SELECT 1 FROM discount_redemptions d WHERE d.transaction_id = p.id AND d.status <> 'released')`,
  },
  {
    text: 'Lo que acreditó esta recarga no es lo que llegó menos lo devuelto',
    where: Prisma.sql`p.transaction_type = 'balance_topup' AND COALESCE((SELECT SUM(m.cents) FROM balance_movements m WHERE m.transaction_id = p.id AND m.refund_id IS NULL), 0) <>
      CASE WHEN p.status = 'approved' THEN ${RECEIVED_CENTS} - COALESCE((SELECT SUM(${REFUND_CENTS}) FROM refunds r WHERE r.transaction_id = p.id AND r.status <> 'dismissed'), 0) ELSE 0 END`,
  },
  {
    text: 'Se pagó con saldo y lo que salió del saldo no es su total',
    where: Prisma.sql`p.payment_method_id = ${BALANCE_METHOD_ID}::uuid AND COALESCE((SELECT SUM(m.cents) FROM balance_movements m WHERE m.transaction_id = p.id AND m.refund_id IS NULL), 0) <> -ROUND(p.amount::numeric * 100)`,
  },
  {
    text: 'Los descuentos usados no suman lo que se descontó',
    where: Prisma.sql`EXISTS (SELECT 1 FROM discount_redemptions d WHERE d.transaction_id = p.id AND d.status <> 'released')
      AND (SELECT SUM(ROUND(d.amount::numeric * 100)) FROM discount_redemptions d WHERE d.transaction_id = p.id AND d.status <> 'released') <> ROUND(p.discount_amount::numeric * 100)`,
  },
];

export async function findMoneyProblems(): Promise<MoneyProblem[]> {
  const found: MoneyProblem[] = [];
  for (const { text, where } of CHECKS) {
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`SELECT p.id FROM payment_transactions p WHERE ${where} ORDER BY p.created_at DESC LIMIT ${SHOWN}`;
    found.push(...rows.map((row) => ({ paymentId: row.id, text })));
  }
  // El saldo de cada persona es la suma de sus movimientos y coincide con el último
  const accounts = await prisma.$queryRaw<Array<{ user_id: string }>>`
    SELECT a.user_id FROM balance_accounts a
    WHERE a.cents <> COALESCE((SELECT SUM(m.cents) FROM balance_movements m WHERE m.user_id = a.user_id), 0)
      OR a.cents <> COALESCE((SELECT m.balance_after FROM balance_movements m WHERE m.user_id = a.user_id ORDER BY m.seq DESC LIMIT 1), 0)
    LIMIT ${SHOWN}`;
  found.push(...accounts.map((row) => ({ paymentId: null, userId: row.user_id, text: 'El saldo de una persona no coincide con sus movimientos' })));
  // Un retiro sale del saldo al pedirlo, y vuelve si se descarta
  const withdrawals = await prisma.$queryRaw<Array<{ user_id: string }>>`
    SELECT r.user_id FROM refunds r
    WHERE r.transaction_id IS NULL AND COALESCE((SELECT SUM(m.cents) FROM balance_movements m WHERE m.refund_id = r.id), 0) <> CASE WHEN r.status = 'dismissed' THEN 0 ELSE -${REFUND_CENTS} END
    LIMIT ${SHOWN}`;
  found.push(...withdrawals.map((row) => ({ paymentId: null, userId: row.user_id, text: 'Un retiro no coincide con lo que salió del saldo' })));
  return found;
}

/** Dónde se revisa un problema */
export const moneyProblemHref = (problem: MoneyProblem) => (problem.paymentId ? `/administrador/dinero/pagos?estado=all&pago=${problem.paymentId}` : `/administrador/personas/${problem.userId}`);

const keyOf = (problem: MoneyProblem) => `${problem.paymentId ?? problem.userId}:${problem.text}`;

/** Una vez al día. Avisa a la administración solo si aparece algo que ayer no estaba. */
export async function checkMoneyDaily(now: Date): Promise<void> {
  const last = await prisma.worker_status.findUnique({ where: { id: 'main' }, select: { money_checked_at: true, money_problems: true } });
  if (last?.money_checked_at && now.getTime() - last.money_checked_at.getTime() < DAY_MS) return;

  const problems = await findMoneyProblems();
  const known = new Set(((last?.money_problems ?? []) as MoneyProblem[]).map(keyOf));
  const fresh = problems.filter((problem) => !known.has(keyOf(problem)));
  await prisma.$transaction(async (tx) => {
    const saved = { money_checked_at: now, money_problems: problems as unknown as Prisma.InputJsonValue };
    await tx.worker_status.upsert({ where: { id: 'main' }, update: saved, create: { id: 'main', heartbeat_at: now, ...saved } });
    if (fresh.length === 0) return;
    await notifyTeam(tx, 'reports.view', {
      title: 'Hay dinero que no cuadra',
      message: `La comprobación diaria encontró ${plural(fresh.length, 'dato')} por revisar. El primero: ${fresh[0].text.toLowerCase()}.`,
      actionUrl: moneyProblemHref(fresh[0]),
      dedupeKey: `money-check:${now.toISOString().slice(0, 10)}`,
    });
  });
}
