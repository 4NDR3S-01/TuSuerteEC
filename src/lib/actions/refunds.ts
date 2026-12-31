'use server';

import { revalidatePath } from 'next/cache';
import { recordAudit } from '../audit';
import { AuthorizationError, getAccountHolder, requirePermission, type User } from '../auth/get-user';
import { prisma } from '../db';
import { formatPrice } from '../format';
import { notify, notifyTeam } from '../notify';
import { moveBalance } from '../balance/ledger';
import { toCents } from '../payments/money';
import { BankAccountError, parseBankAccount, type BankAccountInput } from '../refunds/bank-account';
import { decryptText } from '../refunds/crypto';
import { fileNameFromUrl, safeStoredFileUrl } from '../uploads';

// Forma plana (sin unión discriminada) porque el proyecto compila con `strict: false`
type ActionResult = { success: boolean; error?: string };

class RefundError extends Error {}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refundIdOf(value: unknown): string {
  const id = String(value ?? '');
  if (!UUID_PATTERN.test(id)) throw new RefundError('Devolución no encontrada.');
  return id;
}

function textBetween(value: unknown, min: number, max: number, message: string): string {
  const text = String(value ?? '').trim();
  if (text.length < min || text.length > max) throw new RefundError(message);
  return text;
}

async function toResult<T extends object>(fn: () => Promise<T | void>): Promise<ActionResult & Partial<T>> {
  try {
    const data = await fn();
    revalidatePath('/administrador', 'layout');
    revalidatePath('/app/pagos/[id]', 'page');
    revalidatePath('/app/saldo');
    return { success: true, ...(data ?? {}) } as ActionResult & Partial<T>;
  } catch (error) {
    const known = error instanceof RefundError || error instanceof BankAccountError || error instanceof AuthorizationError;
    if (!known) console.error('[refunds]', error);
    return { success: false, error: known ? (error as Error).message : 'No se pudo completar la operación. Intenta nuevamente.' } as ActionResult & Partial<T>;
  }
}

/** Nadie paga ni cierra su propia devolución, salvo que sea la única persona que puede hacerlo */
async function requireOthersRefund(id: string, admin: User) {
  if ((await prisma.refunds.count({ where: { id, user_id: admin.id } })) === 0) return;
  const others = await prisma.profiles.count({ where: { id: { not: admin.id }, role: 'admin', user: { suspended_at: null } } });
  if (others > 0) throw new RefundError('Es tu devolución: la gestiona otro administrador.');
}

const audit = (actor: User, action: string, id: string, data?: Record<string, unknown>) => ({
  actorId: actor.id, actorRole: actor.role, action, entityType: 'refund', entityId: id, data,
});

/** El participante indica (o corrige, mientras no se pague) la cuenta donde recibe su devolución */
export async function submitRefundAccount(
  refundId: string,
  input: BankAccountInput,
): Promise<ActionResult> {
  return toResult(async () => {
    const id = refundIdOf(refundId);
    // Una suspensión no retiene el dinero que hay que devolver
    const user = await getAccountHolder();
    if (!user) throw new RefundError('Inicia sesión para continuar.');

    const account = parseBankAccount(input);

    await prisma.$transaction(async (tx) => {
      const correction = (await tx.refunds.count({ where: { id, status: 'ready' } })) > 0;
      const readyAt = new Date();
      const updated = await tx.refunds.updateMany({
        where: { id, user_id: user.id, status: { in: ['requested', 'ready'] } },
        data: { status: 'ready', ready_at: readyAt, ...account },
      });
      if (updated.count === 0) throw new RefundError('Esta devolución no existe o ya no admite cambios.');
      await notifyTeam(tx, 'refunds.manage', {
        title: correction ? 'Cambió la cuenta de una devolución' : 'Devolución lista para pagar',
        message: correction
          ? 'Un participante corrigió su cuenta bancaria. Vuelve a consultarla antes de transferir.'
          : 'Un participante indicó su cuenta bancaria. Revisa el detalle y haz la transferencia.',
        actionUrl: '/administrador/dinero/devoluciones',
        // Las correcciones avisan solo en la app: pueden repetirse
        email: correction ? 'none' : 'essential',
        dedupeKey: correction ? `refund-ready:${id}:${readyAt.toISOString()}` : `refund-ready:${id}`,
      });
      await recordAudit(audit(user, 'refund.account', id, { bank: account.bank_name, last4: account.account_last4 }), tx);
    });
  });
}

/** Muestra el número completo a quien hará la transferencia; cada consulta queda registrada */
export async function revealRefundAccount(refundId: string): Promise<ActionResult & { accountNumber?: string; accountVersion?: string }> {
  return toResult(async () => {
    const admin = await requirePermission('refunds.manage');
    const id = refundIdOf(refundId);
    await requireOthersRefund(id, admin);
    const refund = await prisma.refunds.findUnique({ where: { id }, select: { account_number_enc: true, ready_at: true } });
    if (!refund?.account_number_enc || !refund.ready_at) throw new RefundError('El participante aún no indica su cuenta.');
    const accountNumber = decryptText(refund.account_number_enc);
    // En transacción: si no se puede auditar, no se muestra
    await prisma.$transaction((tx) => recordAudit(audit(admin, 'refund.reveal_account', id), tx));
    return { accountNumber, accountVersion: refund.ready_at.toISOString() };
  });
}

/**
 * Registra la transferencia ya hecha fuera del sistema. `accountVersion` identifica la cuenta que vio
 * el administrador: si el participante la cambió después, el pago no se registra.
 */
export async function markRefundPaid(refundId: string, input: { reference: string; receiptUrl: string; accountVersion: string }): Promise<ActionResult> {
  return toResult(async () => {
    const admin = await requirePermission('refunds.manage');
    const id = refundIdOf(refundId);
    await requireOthersRefund(id, admin);
    const reference = textBetween(input?.reference, 3, 80, 'Indica la referencia de la transferencia (entre 3 y 80 caracteres).');
    const receiptUrl = safeStoredFileUrl(String(input?.receiptUrl ?? ''), 'refund-receipts');
    const upload = receiptUrl
      ? await prisma.uploads.findUnique({ where: { file_name: fileNameFromUrl(receiptUrl) }, select: { folder: true } })
      : null;
    if (upload?.folder !== 'refund-receipts') throw new RefundError('Adjunta el comprobante de la transferencia.');

    const own = await prisma.refunds.findUnique({ where: { id }, select: { user_id: true } });
    const repeated = own && (await prisma.refunds.count({ where: { id: { not: id }, status: 'paid', user_id: { not: own.user_id }, transfer_reference: { equals: reference, mode: 'insensitive' } } }));
    if (repeated) throw new RefundError('Esa referencia ya se usó para pagarle a otra persona. Revisa el número de la transferencia.');

    const seen = new Date(String(input?.accountVersion ?? ''));
    const accountVersion = Number.isNaN(seen.getTime()) ? new Date(0) : seen;

    await prisma.$transaction(async (tx) => {
      const updated = await tx.refunds.updateMany({
        where: { id, status: 'ready', ready_at: accountVersion },
        data: { status: 'paid', paid_at: new Date(), processed_by: admin.id, transfer_reference: reference, receipt_url: receiptUrl },
      });
      const refund = await tx.refunds.findUnique({ where: { id } });
      if (!refund) throw new RefundError('Devolución no encontrada.');
      if (updated.count === 0) {
        if (refund.status === 'requested') throw new RefundError('Faltan los datos bancarios del participante.');
        if (refund.status === 'ready') {
          throw new RefundError('El participante cambió su cuenta después de que la consultaste. Si ya transferiste a la anterior, contáctalo antes de volver a pagar.');
        }
        throw new RefundError('Esta devolución ya fue procesada.');
      }
      await notify(tx, {
        userId: refund.user_id,
        title: refund.transaction_id ? 'Devolución realizada' : 'Retiro realizado',
        message: `Transferimos ${formatPrice(refund.amount, refund.currency)} a tu cuenta de ${refund.bank_name} terminada en ${refund.account_last4}. Referencia: ${reference}.`,
        type: 'success',
        actionUrl: refund.transaction_id ? `/app/pagos/${refund.transaction_id}` : '/app/saldo',
        email: 'essential',
        dedupeKey: `refund-paid:${id}`,
      });
      await recordAudit(audit(admin, 'refund.pay', id, { amount: refund.amount, reference, bank: refund.bank_name, last4: refund.account_last4 }), tx);
    });
  });
}

/** Cierra una devolución que no corresponde pagar (por ejemplo, ya se entregó por otro medio) */
export async function dismissRefund(refundId: string, reason: string): Promise<ActionResult> {
  return toResult(async () => {
    const admin = await requirePermission('refunds.manage');
    const id = refundIdOf(refundId);
    await requireOthersRefund(id, admin);
    const cleanReason = textBetween(reason, 5, 300, 'Explica el motivo (entre 5 y 300 caracteres). El participante lo verá.');

    await prisma.$transaction(async (tx) => {
      const updated = await tx.refunds.updateMany({
        where: { id, status: { in: ['requested', 'ready'] } },
        data: { status: 'dismissed', dismiss_reason: cleanReason, processed_by: admin.id },
      });
      if (updated.count === 0) throw new RefundError('Esta devolución no existe o ya fue procesada.');
      const refund = await tx.refunds.findUniqueOrThrow({ where: { id } });
      // El retiro ya había salido del saldo: vuelve entero
      const withdrawal = !refund.transaction_id;
      if (withdrawal) await moveBalance(tx, { userId: refund.user_id, cents: toCents(refund.amount), kind: 'withdrawal_return', key: `withdrawal-return:${id}`, refundId: id, actorId: admin.id });
      await notify(tx, {
        userId: refund.user_id,
        title: withdrawal ? 'Tu retiro volvió a tu saldo' : 'Devolución cerrada sin transferencia',
        message: withdrawal
          ? `No transferimos los ${formatPrice(refund.amount, refund.currency)}: están otra vez en tu saldo. Motivo: ${cleanReason}`
          : `Cerramos la devolución de ${formatPrice(refund.amount, refund.currency)}. Motivo: ${cleanReason} Si no estás de acuerdo, contáctanos.`,
        type: 'warning',
        actionUrl: refund.transaction_id ? `/app/pagos/${refund.transaction_id}` : '/app/saldo',
        email: 'essential',
        dedupeKey: `refund-dismissed:${id}`,
      });
      await recordAudit(audit(admin, 'refund.dismiss', id, { amount: refund.amount, reason: cleanReason }), tx);
    });
  });
}
