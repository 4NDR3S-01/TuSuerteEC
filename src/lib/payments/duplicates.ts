import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma } from '../db';

type Tx = Prisma.TransactionClient | typeof prisma;

/** Misma expresión que el índice `payment_transactions_reference_key_idx` */
const keyOf = (column: Prisma.Sql) => Prisma.sql`upper(regexp_replace(${column}, '[[:space:]_.#/-]+', '', 'g'))`;

/** Referencia sin espacios, signos ni diferencias de mayúsculas: «ab-12 3» y «AB123» son la misma */
export const referenceKey = (reference: string) => reference.replace(/[\s_.#/-]+/g, '').toUpperCase();

/** Un pago cuya transferencia ya se usó: en revisión, aprobado, o rechazado cuando el dinero sí llegó (se devuelve) */
const USED = Prisma.sql`(o.status IN ('pending', 'approved', 'completed') OR o.money_received)`;

export type PaymentMatch = { id: string; same_reference: boolean; same_method: boolean; status: string; full_name: string; created_at: Date };

/** Otros pagos que usan la misma referencia o el mismo archivo que cada uno de los indicados */
export async function findMatches(db: Tx, paymentIds: string[]): Promise<Map<string, PaymentMatch[]>> {
  const found = new Map<string, PaymentMatch[]>();
  if (paymentIds.length === 0) return found;
  const rows = await db.$queryRaw<Array<PaymentMatch & { payment_id: string }>>`
    SELECT p.id AS payment_id, o.id, o.status, pr.full_name, o.created_at,
      COALESCE(${keyOf(Prisma.sql`o.receipt_reference`)} = ${keyOf(Prisma.sql`p.receipt_reference`)}, false) AS same_reference,
      o.payment_method_id = p.payment_method_id AS same_method
    FROM payment_transactions p
    JOIN payment_transactions o ON o.id <> p.id
      AND (${keyOf(Prisma.sql`o.receipt_reference`)} = ${keyOf(Prisma.sql`p.receipt_reference`)} OR o.receipt_hash = p.receipt_hash)
    JOIN profiles pr ON pr.id = o.user_id
    WHERE p.id IN (${Prisma.join(paymentIds.map((id) => Prisma.sql`${id}::uuid`))}) AND ${USED}
    ORDER BY o.created_at DESC
  `;
  for (const { payment_id, ...match } of rows) found.set(payment_id, [...(found.get(payment_id) ?? []), match]);
  return found;
}

/**
 * ¿Ya se usó esta referencia en el mismo método? El bloqueo consultivo serializa las solicitudes simultáneas.
 * Con otro método puede ser una coincidencia: se acepta y quien revisa ve la alerta.
 */
export async function referenceAlreadyUsed(tx: Prisma.TransactionClient, paymentMethodId: string, reference: string): Promise<boolean> {
  const key = referenceKey(reference);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`reference:${key}`}))`;
  const [{ used }] = await tx.$queryRaw<Array<{ used: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM payment_transactions o
      WHERE ${keyOf(Prisma.sql`o.receipt_reference`)} = ${key} AND o.payment_method_id = ${paymentMethodId}::uuid AND ${USED}
    ) AS used
  `;
  return used;
}
