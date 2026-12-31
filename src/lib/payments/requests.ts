import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { recordAudit } from '../audit';
import type { AccountHolder, User } from '../auth/get-user';
import { can } from '../auth/roles';
import { formatPrice, plural } from '../format';
import { notify } from '../notify';
import { isUuid } from '../queries/page';
import { ticketsHeldOrPending } from '../raffle/entries';
import { isExcluded } from '../raffle/exclude';
import { planTerms } from '../subscriptions/terms';
import { DiscountError, discountStillFree, quoteDiscounts, releaseDiscounts, resolveDiscount, type DiscountQuote, type DiscountScope } from '../marketing/discounts';
import { fileNameFromUrl, safeStoredFileUrl } from '../uploads';
import { referenceAlreadyUsed, referenceKey } from './duplicates';
import { fromCents, toCents } from './money';
import { PURCHASE_SELECT, acceptsProof, accountOf, awaitingProof, expirePurchases, purchaseDeadline, requiresProof, toPurchase, type PaymentAccount, type Purchase } from './purchase';
import { fetchPaymentMethodById } from './server';
import { MANUAL_PAYMENT_TYPES, type PaymentMethod } from './types';

type Tx = Prisma.TransactionClient;

/** Error con mensaje apto para mostrar al participante */
export class PaymentRequestError extends Error {}

export const MAX_TICKETS_PER_REQUEST = 100;
export const MAX_PENDING_REQUESTS_PER_RAFFLE = 3;

export const TEAM_CANNOT_BUY = 'Eres parte del equipo que organiza los sorteos: no puedes comprar boletos ni planes.';

function requireParticipant(user: User) {
  if (!can(user.role, 'raffles.participate')) throw new PaymentRequestError(TEAM_CANNOT_BUY);
}

/** Una cuenta suspendida no compra, pero puede enviar el comprobante de lo que ya pagó */
type Buyer = User & { suspension?: AccountHolder['suspension'] };

export type PaymentProof = { reference: string; receiptUrl?: string | null; notes?: string | null };
/** `amount`: el total que la persona vio; si no coincide con el del servidor, no se registra */
export type PlanPurchaseInput = { paymentMethodId: string; discountCode?: string | null; /** Usar los descuentos ganados; se guardan solo si dice que no */ useRewards?: boolean; amount?: number };
export type RafflePurchaseInput = PlanPurchaseInput & { tickets: number };

async function loadPaymentMethod(paymentMethodId: string, scope: DiscountScope): Promise<PaymentMethod> {
  const method = await fetchPaymentMethodById(String(paymentMethodId ?? ''));
  const scopes = method?.config?.scopes ?? [];
  if (!method || !method.is_active || !MANUAL_PAYMENT_TYPES.includes(method.type) || !scopes.includes(scope)) {
    throw new PaymentRequestError(scope === 'plans' ? 'Método de pago no disponible para planes.' : 'Método de pago no disponible para sorteos.');
  }
  return method;
}

/** Valida referencia, notas y comprobante (que debe haber sido subido por el mismo usuario) */
async function validateProof(user: Buyer, account: PaymentAccount, proof: PaymentProof) {
  const reference = String(proof.reference ?? '').trim();
  if (reference.length < 3 || reference.length > 60 || referenceKey(reference).length < 3 || !/^[\p{L}\p{N}\s\-_.#/]+$/u.test(reference)) {
    throw new PaymentRequestError('Ingresa el número de comprobante o transacción (entre 3 y 60 letras o números, sin símbolos especiales).');
  }

  const notes = proof.notes ? String(proof.notes).trim().slice(0, 500) : null;

  let receiptUrl: string | null = null;
  let receiptHash: string | null = null;
  if (proof.receiptUrl) {
    receiptUrl = safeStoredFileUrl(String(proof.receiptUrl), 'payment-receipts');
    const upload = receiptUrl
      ? await prisma.uploads.findUnique({ where: { file_name: fileNameFromUrl(receiptUrl) }, select: { owner_id: true, sha256: true } })
      : null;
    if (!receiptUrl || upload?.owner_id !== user.id) {
      throw new PaymentRequestError('El comprobante adjunto no es válido. Súbelo nuevamente.');
    }
    receiptHash = upload.sha256;
  }

  if (requiresProof(account) && !receiptUrl) {
    throw new PaymentRequestError('Debes adjuntar el comprobante de pago.');
  }

  return { reference, notes, receiptUrl, receiptHash };
}

/** Una transferencia paga una sola vez: su referencia no se acepta si ya está en revisión, se aprobó o se devolvió */
async function assertUniqueReference(tx: Tx, paymentMethodId: string, reference: string) {
  if (await referenceAlreadyUsed(tx, paymentMethodId, reference)) {
    throw new PaymentRequestError('Este número de comprobante ya fue registrado. Si crees que es un error, contáctanos.');
  }
}

async function applyDiscounts(tx: Tx, params: Parameters<typeof quoteDiscounts>[1]): Promise<DiscountQuote | null> {
  try {
    return await quoteDiscounts(tx, params);
  } catch (error) {
    if (error instanceof DiscountError) throw new PaymentRequestError(error.message);
    throw error;
  }
}

/** Reserva cada descuento a nombre de esta compra */
async function reserveDiscounts(tx: Tx, userId: string, transactionId: string, discount: DiscountQuote | null) {
  if (!discount) return;
  await tx.discount_redemptions.createMany({ data: discount.lines.map((line) => ({ code_id: line.codeId, user_id: userId, transaction_id: transactionId, amount: fromCents(line.cents) })) });
}

/** Constancia de que el pago quedó registrado y en revisión */
function notifyReceived(tx: Tx, userId: string, transactionId: string, detail: string, late: boolean, submittedAt: Date) {
  return notify(tx, {
    userId,
    title: 'Pago recibido',
    message: late
      ? `Registramos ${detail}, pero esta compra ya no estaba disponible. Si confirmamos que recibimos el dinero, te lo devolvemos.`
      : `Registramos ${detail}. Lo verificaremos con el banco y te avisaremos el resultado.`,
    actionUrl: `/app/pagos/${transactionId}`,
    email: 'essential',
    dedupeKey: `payment-received:${transactionId}:${submittedAt.toISOString()}`,
  });
}

/** El cliente debe pagar exactamente lo que se registra */
function assertSeenAmount(seen: number | undefined, amount: number) {
  if (seen !== undefined && seen !== null && toCents(Number(seen)) !== toCents(amount)) {
    throw new PaymentRequestError(`El total cambió: ahora es ${formatPrice(amount)}. Actualiza la página antes de pagar.`);
  }
}

function toUserError(error: unknown, fallback: string): never {
  if (error instanceof PaymentRequestError) throw error;
  console.error('[payments] request error:', error);
  throw new PaymentRequestError(fallback);
}

// ---------------------------------------------------------------------------
// Boletos de sorteo
// ---------------------------------------------------------------------------

/** Valida que el sorteo acepte compras ahora mismo y devuelve sus datos */
export async function loadPurchasableRaffle(raffleId: string, db: Tx | typeof prisma = prisma) {
  const raffle = await db.raffles.findUnique({
    where: { id: String(raffleId ?? '') },
    select: { id: true, title: true, status: true, ticket_price: true, entry_mode: true, max_entries_per_user: true, start_date: true, end_date: true, automation_paused_at: true },
  });

  if (!raffle) throw new PaymentRequestError('No se encontró el sorteo seleccionado.');
  if (raffle.status !== 'active') throw new PaymentRequestError('Este sorteo ya no está recibiendo participaciones.');
  if (raffle.automation_paused_at) throw new PaymentRequestError('Este sorteo está en pausa mientras lo revisamos. Intenta más tarde.');
  if (raffle.entry_mode === 'subscribers_only') {
    throw new PaymentRequestError('En este sorteo solo participan los suscriptores; no se venden boletos.');
  }
  const now = new Date();
  if (raffle.start_date && raffle.start_date > now) throw new PaymentRequestError('Este sorteo todavía no abre sus participaciones.');
  if (raffle.end_date && raffle.end_date <= now) throw new PaymentRequestError('El período de participación de este sorteo ya terminó.');
  if (!raffle.ticket_price || raffle.ticket_price <= 0) throw new PaymentRequestError('Este sorteo no tiene un precio configurado.');

  return raffle as typeof raffle & { ticket_price: number };
}

/** Registra la compra con su total fijo. Si ya hay una sin terminar para este sorteo, devuelve esa. */
export async function startRafflePurchase(user: User, raffleId: string, input: RafflePurchaseInput): Promise<{ purchase: Purchase; existing: boolean }> {
  requireParticipant(user);
  const tickets = Number(input.tickets);
  if (!Number.isInteger(tickets) || tickets < 1 || tickets > MAX_TICKETS_PER_REQUEST) {
    throw new PaymentRequestError(`Puedes solicitar entre 1 y ${MAX_TICKETS_PER_REQUEST} boletos por pago.`);
  }

  if (!isUuid(raffleId)) throw new PaymentRequestError('No se encontró el sorteo seleccionado.');
  await expirePurchases(new Date(), user.id);
  const { id } = await loadPurchasableRaffle(raffleId);
  const method = await loadPaymentMethod(input.paymentMethodId, 'raffles');

  try {
    return await prisma.$transaction(async (tx) => {
      // Bloquear el sorteo serializa las solicitudes del mismo sorteo (límites por usuario)
      await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${id}::uuid FOR UPDATE`;
      // El sorteo pudo cerrar o cambiar de precio mientras se esperaba el bloqueo
      const raffle = await loadPurchasableRaffle(id, tx);
      const subtotal = fromCents(toCents(raffle.ticket_price) * tickets);
      const now = new Date();

      const open = await tx.payment_transactions.findFirst({ where: { user_id: user.id, raffle_id: raffle.id, ...awaitingProof(now) }, select: PURCHASE_SELECT });
      if (open) return { purchase: toPurchase(open), existing: true };

      if (await isExcluded(tx, raffle.id, user.id)) throw new PaymentRequestError('Tu participación en este sorteo fue excluida. Si crees que es un error, contáctanos.');
      const held = await ticketsHeldOrPending(tx, raffle.id, user.id);
      if (held.pendingRequests >= MAX_PENDING_REQUESTS_PER_RAFFLE) {
        throw new PaymentRequestError('Tienes varios pagos en revisión para este sorteo. Espera a que los verifiquemos antes de comprar más.');
      }
      if (raffle.max_entries_per_user && held.entries + held.pendingTickets + tickets > raffle.max_entries_per_user) {
        const available = Math.max(0, raffle.max_entries_per_user - held.entries - held.pendingTickets);
        throw new PaymentRequestError(
          available === 0
            ? `Ya alcanzaste el máximo de ${raffle.max_entries_per_user} participaciones (incluye pagos en revisión).`
            : `Solo puedes solicitar ${plural(available, 'boleto')} más en este sorteo.`,
        );
      }

      const discount = await applyDiscounts(tx, { code: input.discountCode, useRewards: input.useRewards, userId: user.id, scope: 'raffles', raffleId: raffle.id, subtotal });
      const amount = discount ? discount.total : subtotal;
      assertSeenAmount(input.amount, amount);

      const transaction = await tx.payment_transactions.create({
        data: {
          user_id: user.id,
          raffle_id: raffle.id,
          payment_method_id: method.id,
          transaction_type: 'raffle_ticket',
          amount,
          subtotal,
          discount_amount: discount?.discount ?? 0,
          currency: method.config?.currency ?? 'USD',
          status: 'awaiting',
          expires_at: purchaseDeadline(now, raffle.end_date),
          metadata: {
            payment_type: method.type,
            payment_method_name: method.name,
            payment_account: accountOf(method) as Prisma.InputJsonValue,
            raffle: { id: raffle.id, title: raffle.title },
            ticket_price: raffle.ticket_price,
            tickets_requested: tickets,
            amount_confirmed: amount,
            discounts: discount?.names ?? null,
            requested_at: new Date().toISOString(),
          },
        },
        select: PURCHASE_SELECT,
      });

      await reserveDiscounts(tx, user.id, transaction.id, discount);

      return { purchase: toPurchase(transaction), existing: false };
    });
  } catch (error) {
    toUserError(error, 'No pudimos registrar tu compra. Intenta nuevamente.');
  }
}

// ---------------------------------------------------------------------------
// Planes
// ---------------------------------------------------------------------------

export async function startPlanPurchase(user: User, planId: string, input: PlanPurchaseInput): Promise<{ purchase: Purchase; existing: boolean }> {
  requireParticipant(user);
  const id = String(planId ?? '');
  if (!isUuid(id)) throw new PaymentRequestError('El plan seleccionado no está disponible.');
  await expirePurchases(new Date(), user.id);
  const method = await loadPaymentMethod(input.paymentMethodId, 'plans');

  try {
    return await prisma.$transaction(async (tx) => {
      // Serializa las solicitudes del mismo usuario
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-request:${user.id}`}))`;

      // Con el plan bloqueado no se puede editar ni eliminar mientras se registra el pago
      await tx.$queryRaw`SELECT id FROM plans WHERE id = ${id}::uuid FOR SHARE`;
      const plan = await tx.plans.findUnique({ where: { id } });
      if (!plan?.is_active) throw new PaymentRequestError('El plan seleccionado no está disponible.');
      const subtotal = fromCents(toCents(plan.price));

      const open = await tx.payment_transactions.findFirst({ where: { user_id: user.id, transaction_type: 'subscription', ...awaitingProof(new Date()) }, select: PURCHASE_SELECT });
      if (open) return { purchase: toPurchase(open), existing: true };
      const pending = await tx.payment_transactions.count({
        where: { user_id: user.id, transaction_type: 'subscription', status: 'pending' },
      });
      if (pending > 0) {
        throw new PaymentRequestError('Ya tienes una solicitud de suscripción en revisión. Espera a que la verifiquemos.');
      }

      const discount = await applyDiscounts(tx, { code: input.discountCode, useRewards: input.useRewards, userId: user.id, scope: 'plans', subtotal });
      const amount = discount ? discount.total : subtotal;
      assertSeenAmount(input.amount, amount);

      const transaction = await tx.payment_transactions.create({
        data: {
          user_id: user.id,
          payment_method_id: method.id,
          transaction_type: 'subscription',
          amount,
          subtotal,
          discount_amount: discount?.discount ?? 0,
          currency: (plan.currency || 'USD').toUpperCase(),
          status: 'awaiting',
          expires_at: purchaseDeadline(new Date(), null),
          metadata: {
            payment_type: method.type,
            payment_method_name: method.name,
            payment_account: accountOf(method) as Prisma.InputJsonValue,
            plan_id: plan.id,
            plan_name: plan.name,
            plan_interval: plan.interval,
            plan_terms: planTerms(plan),
            plan_price: plan.price,
            plan_currency: plan.currency,
            discounts: discount?.names ?? null,
            requested_at: new Date().toISOString(),
          },
        },
        select: PURCHASE_SELECT,
      });

      await reserveDiscounts(tx, user.id, transaction.id, discount);

      return { purchase: toPurchase(transaction), existing: false };
    });
  } catch (error) {
    toUserError(error, 'No pudimos registrar tu solicitud. Intenta nuevamente.');
  }
}

// ---------------------------------------------------------------------------
// Comprobante
// ---------------------------------------------------------------------------

type StoredPurchase = Prisma.payment_transactionsGetPayload<object>;

/**
 * ¿Esta compra todavía puede dar boletos o plan? A tiempo conserva su lugar y su código.
 * Vencida, cambiada o rechazada los soltó: se comprueba otra vez, para que nadie pase su máximo ni repita un código.
 */
export async function stillFits(tx: Tx, user: { id: string; role: string; suspended: boolean }, payment: StoredPurchase, now: Date): Promise<boolean> {
  const onTime = payment.status === 'awaiting' && payment.expires_at! > now;
  if (payment.raffle_id) {
    // Con el sorteo bloqueado, el cierre espera este comprobante o ya ocurrió
    await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${payment.raffle_id}::uuid FOR UPDATE`;
    const raffle = await tx.raffles.findUniqueOrThrow({ where: { id: payment.raffle_id }, select: { status: true, end_date: true, max_entries_per_user: true } });
    const selling = raffle.status === 'active' && (!raffle.end_date || raffle.end_date > now);
    // Un rechazo se puede corregir mientras se revisan los últimos pagos
    const inReview = (onTime || payment.status === 'rejected') && ['active', 'verifying'].includes(raffle.status);
    if ((!selling && !inReview) || (await isExcluded(tx, payment.raffle_id, user.id))) return false;
    if (!onTime && raffle.max_entries_per_user) {
      const held = await ticketsHeldOrPending(tx, payment.raffle_id, user.id);
      const tickets = Number((payment.metadata as { tickets_requested?: number } | null)?.tickets_requested) || 1;
      if (held.entries + held.pendingTickets + tickets > raffle.max_entries_per_user) return false;
    }
  }
  if (onTime) return true;
  if (user.suspended || !can(user.role, 'raffles.participate')) return false;
  // Siempre en el mismo orden: dos pagos que comparten descuentos no se esperan entre sí
  const used = await tx.discount_redemptions.findMany({ where: { transaction_id: payment.id }, orderBy: { code_id: 'asc' }, select: { code_id: true } });
  for (const { code_id } of used) if (!(await discountStillFree(tx, code_id, user.id))) return false;
  return true;
}

/**
 * Recibe el comprobante de una compra y la pasa a revisión. También sirve para corregir uno rechazado sin transferir otra vez.
 * Si la compra ya no cabe, el pago se registra igual: al confirmar el dinero, se devuelve.
 */
export async function submitProof(user: Buyer, transactionId: string, input: PaymentProof): Promise<{ late: boolean }> {
  const own = isUuid(transactionId)
    ? await prisma.payment_transactions.findFirst({ where: { id: transactionId, user_id: user.id }, select: { ...PURCHASE_SELECT, payment_method_id: true } })
    : null;
  if (!own) throw new PaymentRequestError('No encontramos esta compra.');
  const proof = await validateProof(user, toPurchase(own).account, input);

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payment_transactions WHERE id = ${own.id}::uuid FOR UPDATE`;
      const payment = await tx.payment_transactions.findUniqueOrThrow({ where: { id: own.id }, include: { refunds: { select: { status: true } } } });
      if (!acceptsProof(payment) || payment.refunds.some((refund) => refund.status !== 'dismissed')) {
        throw new PaymentRequestError(payment.status === 'pending' ? 'Ya recibimos el comprobante de esta compra. Lo estamos revisando.' : 'Esta compra ya se resolvió. Actualiza la página.');
      }
      const now = new Date();
      const late = !(await stillFits(tx, { id: user.id, role: user.role, suspended: Boolean(user.suspension) }, payment, now));

      await assertUniqueReference(tx, payment.payment_method_id, proof.reference);
      if (!late) await tx.discount_redemptions.updateMany({ where: { transaction_id: payment.id }, data: { status: 'pending' } });
      await tx.payment_transactions.update({
        where: { id: payment.id },
        data: {
          status: 'pending', is_late: late, submitted_at: now, expires_at: null,
          receipt_reference: proof.reference, receipt_url: proof.receiptUrl, receipt_hash: proof.receiptHash,
          reviewed_at: null, reviewed_by: null, rejection_reason: null, admin_comment: null, money_received: null, received_cents: null,
          metadata: { ...((payment.metadata ?? {}) as Prisma.JsonObject), notes: proof.notes } as Prisma.InputJsonValue,
        },
      });

      const metadata = (payment.metadata ?? {}) as { tickets_requested?: number; plan_id?: string };
      await recordAudit(
        {
          actorId: user.id, actorRole: user.role, action: 'payment.request', entityType: 'payment', entityId: payment.id,
          data: {
            ...(payment.raffle_id ? { raffle_id: payment.raffle_id, tickets: metadata.tickets_requested ?? 1 } : { plan_id: metadata.plan_id }),
            amount: payment.amount, ...(late ? { late } : {}), ...(payment.status === 'rejected' ? { previous_rejection: payment.rejection_reason, previous_reference: payment.receipt_reference } : {}),
          },
        },
        tx,
      );
      await notifyReceived(tx, user.id, payment.id, `tu pago de ${formatPrice(payment.amount, payment.currency)} por ${toPurchase(own).concept}`, late, now);
      return { late };
    });
  } catch (error) {
    toUserError(error, 'No pudimos registrar tu comprobante. Tu compra sigue guardada: intenta nuevamente.');
  }
}

/** Descarta una compra sin comprobante, por ejemplo para cambiar la cantidad */
export async function cancelPurchase(user: User, transactionId: string): Promise<void> {
  if (!isUuid(transactionId)) throw new PaymentRequestError('No encontramos esta compra.');
  await prisma.$transaction(async (tx) => {
    const canceled = await tx.payment_transactions.updateMany({ where: { id: transactionId, user_id: user.id, status: 'awaiting' }, data: { status: 'canceled' } });
    if (canceled.count === 0) throw new PaymentRequestError('Esta compra ya no se puede cambiar. Actualiza la página.');
    await releaseDiscounts(tx, [transactionId]);
  });
}

/** Comprueba un código antes de pagar; no lo reserva */
export async function previewDiscount(user: User, params: { code: string; scope: DiscountScope; raffleId?: string | null; subtotal: number }) {
  try {
    return await resolveDiscount(prisma as unknown as Tx, { ...params, userId: user.id });
  } catch (error) {
    if (error instanceof DiscountError) throw new PaymentRequestError(error.message);
    throw error;
  }
}
