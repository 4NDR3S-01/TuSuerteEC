'use server';

import { revalidatePath } from 'next/cache';
import { recordAudit } from '../audit';
import { confirmPassword, PasswordConfirmationError } from '../auth/confirm-password';
import { AuthorizationError, getAccountHolder, getCurrentUser, requirePermission, type User } from '../auth/get-user';
import { can } from '../auth/roles';
import { BalanceError, balanceOf, lockBalance, moveBalance } from '../balance/ledger';
import { prisma } from '../db';
import { formatPrice } from '../format';
import { notify, notifyTeam } from '../notify';
import { fromCents, toCents } from '../payments/money';
import { isUuid } from '../queries/page';
import { BankAccountError, parseBankAccount, type BankAccountInput } from '../refunds/bank-account';
import { checkRateLimit } from '../security/rate-limit';
import { SettingsError, getBalanceSettings, parseBalanceSettings, saveBalanceSettings, type BalanceSettings } from '../settings';

// Forma plana (sin unión discriminada) porque el proyecto compila con `strict: false`
type ActionResult = { success: boolean; error?: string };

const MIN_WITHDRAWAL_CENTS = 100;
const money = (cents: number) => formatPrice(fromCents(cents));

async function toResult(fn: () => Promise<void>): Promise<ActionResult> {
  try {
    await fn();
    for (const area of ['/administrador', '/staff', '/app']) revalidatePath(area, 'layout');
    revalidatePath('/cuenta-suspendida');
    return { success: true };
  } catch (error) {
    const known = [BalanceError, BankAccountError, SettingsError, AuthorizationError, PasswordConfirmationError].some((type) => error instanceof type);
    if (!known) console.error('[balance]', error);
    return { success: false, error: known ? (error as Error).message : 'No se pudo completar. Intenta nuevamente.' };
  }
}

function requireId(value: unknown): string {
  if (!isUuid(value as string)) throw new BalanceError('No encontramos lo que buscas. Actualiza la página.');
  return value as string;
}

function limitAttempts(user: User, key: string) {
  if (!checkRateLimit(`${key}:${user.id}`, { limit: 20, windowMs: 60 * 60 * 1000 }).allowed) throw new BalanceError('Hiciste demasiados intentos. Espera unos minutos.');
}

/** Retira saldo a una cuenta propia. Sale del saldo al pedirlo; vuelve si no se puede transferir. También con la cuenta suspendida o el saldo apagado. */
export async function requestWithdrawal(input: { cents: number } & BankAccountInput): Promise<ActionResult> {
  return toResult(async () => {
    const user = await getAccountHolder();
    if (!user) throw new BalanceError('Inicia sesión para continuar.');
    limitAttempts(user, 'withdrawal');
    const cents = Number(input?.cents);
    if (!Number.isInteger(cents) || cents < MIN_WITHDRAWAL_CENTS) throw new BalanceError(`El retiro mínimo es de ${money(MIN_WITHDRAWAL_CENTS)}.`);
    const account = parseBankAccount(input);

    await prisma.$transaction(async (tx) => {
      const available = await lockBalance(tx, user.id);
      if (cents > available) throw new BalanceError(`Puedes retirar hasta ${money(available)}.`);
      if ((await tx.refunds.count({ where: { user_id: user.id, transaction_id: null, status: 'ready' } })) > 0) throw new BalanceError('Ya tienes un retiro en camino. Espera a que lo transfiramos.');
      const { id } = await tx.refunds.create({
        data: { user_id: user.id, amount: fromCents(cents), reason: 'Retiro de saldo.', status: 'ready', ready_at: new Date(), ...account }, select: { id: true },
      });
      await moveBalance(tx, { userId: user.id, cents: -cents, kind: 'withdrawal', key: `withdrawal:${id}`, refundId: id, actorId: user.id });
      await notify(tx, {
        userId: user.id, title: 'Recibimos tu pedido de retiro', message: `Transferiremos ${money(cents)} a tu cuenta de ${account.bank_name} terminada en ${account.account_last4}. Te avisaremos cuando esté hecho.`,
        actionUrl: '/app/saldo', email: 'essential', dedupeKey: `withdrawal:${id}`,
      });
      await notifyTeam(tx, 'refunds.manage', {
        title: 'Retiro de saldo por pagar', message: `Una persona pidió retirar ${money(cents)}. Revisa el detalle y haz la transferencia.`, actionUrl: `/administrador/dinero/devoluciones?devolucion=${id}`, email: 'essential', dedupeKey: `refund-ready:${id}`,
      });
      await recordAudit({ actorId: user.id, actorRole: user.role, action: 'balance.withdraw', entityType: 'refund', entityId: id, data: { amount: fromCents(cents), bank: account.bank_name, last4: account.account_last4 } }, tx);
    });
  });
}

/** Recibe una devolución en el saldo, al instante. Solo si no dio una cuenta: con ella, alguien puede estar transfiriendo ya. */
export async function takeRefundAsBalance(refundId: string): Promise<ActionResult> {
  return toResult(async () => {
    const id = requireId(refundId);
    const user = await getCurrentUser();
    if (!user) throw new BalanceError('Inicia sesión para continuar.');
    if (!can(user.role, 'raffles.participate')) throw new BalanceError('El equipo no usa saldo. Indica tu cuenta bancaria.');

    await prisma.$transaction(async (tx) => {
      const { enabled, maxCents } = await getBalanceSettings(tx);
      if (!enabled) throw new BalanceError('El saldo no está disponible por ahora. Indica tu cuenta bancaria.');
      const taken = await tx.refunds.updateMany({ where: { id, user_id: user.id, status: 'requested', transaction_id: { not: null } }, data: { status: 'paid', destination: 'balance', paid_at: new Date() } });
      if (taken.count === 0) throw new BalanceError('Esta devolución ya no se puede pasar al saldo. Actualiza la página.');
      const refund = await tx.refunds.findUniqueOrThrow({ where: { id } });
      const cents = toCents(refund.amount);
      const before = await lockBalance(tx, user.id);
      if (before + cents > maxCents) throw new BalanceError(`Pasarías el saldo máximo de ${money(maxCents)}. Indica tu cuenta bancaria para recibirlo.`);
      await moveBalance(tx, { userId: user.id, cents, kind: 'refund', key: `refund:${id}`, transactionId: refund.transaction_id!, refundId: id, actorId: user.id });
      await recordAudit({ actorId: user.id, actorRole: user.role, action: 'refund.to_balance', entityType: 'refund', entityId: id, data: { amount: refund.amount } }, tx);
    });
  });
}

/** Pide un ajuste manual. No mueve nada hasta que otra persona lo apruebe. */
export async function requestAdjustment(input: { userId: string; cents: number; reason: string }): Promise<ActionResult> {
  return toResult(async () => {
    const admin = await requirePermission('refunds.manage');
    const userId = requireId(input?.userId);
    if (userId === admin.id) throw new BalanceError('No puedes ajustar tu propio saldo.');
    const cents = Number(input.cents);
    if (!Number.isInteger(cents) || cents === 0 || Math.abs(cents) > 1_000_000) throw new BalanceError('Escribe un monto con hasta dos decimales.');
    const reason = String(input.reason ?? '').trim();
    if (reason.length < 10 || reason.length > 300) throw new BalanceError('Explica el motivo (entre 10 y 300 caracteres). La persona lo verá.');

    await prisma.$transaction(async (tx) => {
      if ((await tx.profiles.count({ where: { id: userId } })) === 0) throw new BalanceError('No encontramos a esta persona.');
      const others = await tx.profiles.count({ where: { role: 'admin', id: { notIn: [admin.id, userId] }, user: { suspended_at: null } } });
      if (others === 0) throw new BalanceError('Un ajuste lo aprueba otra persona de administración, y no hay ninguna. Agrega a alguien primero.');
      const before = await balanceOf(tx, userId);
      if (before + cents < 0) throw new BalanceError(`No puedes quitar más de lo que tiene: ${money(before)}.`);
      const { id } = await tx.balance_adjustments.create({ data: { user_id: userId, cents, reason, requested_by: admin.id }, select: { id: true } });
      await notifyTeam(tx, 'refunds.manage', { title: 'Ajuste de saldo por decidir', message: `Hay un ajuste de ${money(cents)} que espera a una segunda persona.`, actionUrl: '/administrador/dinero/saldos', dedupeKey: `balance-adjustment:${id}` });
      await recordAudit({ actorId: admin.id, actorRole: admin.role, action: 'balance.adjust_request', entityType: 'user', entityId: userId, data: { adjustment_id: id, amount: fromCents(cents), reason } }, tx);
    });
  });
}

export async function decideAdjustment(adjustmentId: string, approve: boolean): Promise<ActionResult> {
  return toResult(async () => {
    const admin = await requirePermission('refunds.manage');
    const id = requireId(adjustmentId);
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM balance_adjustments WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.balance_adjustments.findUnique({ where: { id } });
      if (!row || row.status !== 'pending') throw new BalanceError('Este ajuste ya se decidió. Actualiza la página.');
      if (row.user_id === admin.id) throw new BalanceError('Es tu saldo: lo decide otra persona.');
      // Quien lo pidió puede retirarlo, pero no aprobarlo
      if (approve && row.requested_by === admin.id) throw new BalanceError('Lo pediste tú: debe aprobarlo otra persona de administración.');
      await tx.balance_adjustments.update({ where: { id }, data: { status: approve ? 'approved' : 'rejected', decided_by: admin.id, decided_at: new Date() } });
      if (approve) {
        const balance = await moveBalance(tx, { userId: row.user_id, cents: row.cents, kind: 'adjustment', key: `adjustment:${id}`, adjustmentId: id, actorId: admin.id });
        await notify(tx, {
          userId: row.user_id, title: 'Ajustamos tu saldo', message: `${row.cents > 0 ? 'Sumamos' : 'Quitamos'} ${money(Math.abs(row.cents))}. Motivo: ${row.reason.replace(/\.?$/, '.')} Ahora tienes ${money(balance)}. Si no estás de acuerdo, contáctanos.`,
          actionUrl: '/app/saldo', email: 'essential', dedupeKey: `adjustment:${id}`,
        });
      }
      await recordAudit({ actorId: admin.id, actorRole: admin.role, action: approve ? 'balance.adjust_approve' : 'balance.adjust_reject', entityType: 'user', entityId: row.user_id, data: { adjustment_id: id, amount: fromCents(row.cents) } }, tx);
    });
  });
}

/** Encender pide declarar que ya hay consulta legal: es guardar dinero ajeno */
export async function updateBalanceSettings(input: BalanceSettings & { legalConfirmed?: boolean }, password?: string): Promise<ActionResult> {
  return toResult(async () => {
    const admin = await requirePermission('settings.manage');
    const settings = parseBalanceSettings(input);
    const before = await getBalanceSettings();
    if (settings.enabled && !before.enabled && input.legalConfirmed !== true) throw new BalanceError('Confirma que ya hiciste la consulta legal antes de encender el saldo.');
    await confirmPassword(admin.id, password);
    await saveBalanceSettings(settings, admin.id);
    await recordAudit({ actorId: admin.id, actorRole: admin.role, action: 'settings.balance_update', entityType: 'settings', entityId: 'balance', data: { before, after: settings, ...(settings.enabled && !before.enabled ? { legal_confirmed: true } : {}) } });
  });
}
