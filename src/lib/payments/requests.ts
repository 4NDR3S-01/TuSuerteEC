import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { recordAudit } from '../audit';
import type { AccountHolder, User } from '../auth/get-user';
import { can } from '../auth/roles';
import { BalanceError, balanceOf, moveBalance } from '../balance/ledger';
import { BALANCE_METHOD_ID, BALANCE_METHOD_TYPE, TOPUP } from '../balance/method';
import { formatPrice, plural } from '../format';
import { notify } from '../notify';
import { isUuid } from '../queries/page';
import { ticketsHeldOrPending } from '../raffle/entries';
import { isExcluded } from '../raffle/exclude';
import { planTerms } from '../subscriptions/terms';
import { DiscountError, discountStillFree, quoteDiscounts, releaseDiscounts, resolveDiscount, type DiscountQuote, type DiscountScope } from '../marketing/discounts';
import { getBalanceSettings } from '../settings';
import { fileNameFromUrl, safeStoredFileUrl } from '../uploads';
import { referenceAlreadyUsed, referenceKey } from './duplicates';
import { afterFulfil, fulfil } from './fulfil';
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
export type PlanPurchaseInput = { paymentMethodId?: string; /** Pagar con saldo: se entrega en el acto. El identificador del intento impide cobrar dos veces */ balanceAttempt?: string; discountCode?: string | null; /** Usar los descuentos ganados; se guardan solo si dice que no */ useRewards?: boolean; amount?: number };
export type RafflePurchaseInput = PlanPurchaseInput & { tickets: number };

async function loadPaymentMethod(paymentMethodId: string, scope: DiscountScope): Promise<PaymentMethod> {
  const method = await fetchPaymentMethodById(String(paymentMethodId ?? ''));
  const scopes = method?.config?.scopes ?? [];
  if (!method || !method.is_active || !MANUAL_PAYMENT_TYPES.includes(method.type) || !scopes.includes(scope)) {
    throw new PaymentRequestError(scope === 'plans' ? 'Método de pago no disponible para planes.' : 'Método de pago no disponible para sorteos.');
  }
  return method;
}

/** El saldo como método de pago. Fuera de la compra: su fila se comparte entre todas. */
async function balanceMethod(): Promise<PaymentMethod> {
  if (!(await getBalanceSettings()).enabled) throw new PaymentRequestError('Por ahora no se puede pagar con saldo. Elige otra forma de pago.');
  // Las primeras compras a la vez no chocan al crearla
  await prisma.payment_methods.createMany({ data: [{ id: BALANCE_METHOD_ID, name: 'Saldo', type: BALANCE_METHOD_TYPE, is_active: false, config: {} }], skipDuplicates: true });
  const row = await prisma.payment_methods.findUniqueOrThrow({ where: { id: BALANCE_METHOD_ID } });
  return row as unknown as PaymentMethod;
}

const methodFor = (input: PlanPurchaseInput, scope: DiscountScope) => (input.balanceAttempt ? balanceMethod() : loadPaymentMethod(input.paymentMethodId ?? '', scope));

type Started = { purchase: Purchase; existing: boolean; /** Pagada con saldo: ya se entregó */ paid?: { numbers: string[]; balanceCents: number } };
type Settled = { started: Started; outcome?: Awaited<ReturnType<typeof fulfil>> };

/** Si este intento ya se cobró (doble toque o conexión perdida), devuelve esa compra */
async function findAttempt(tx: Tx, userId: string, attempt: string | undefined): Promise<Settled | null> {
  if (attempt === undefined) return null;
  if (!isUuid(attempt)) throw new PaymentRequestError('No pudimos registrar tu compra. Actualiza la página.');
  const done = await tx.payment_transactions.findUnique({ where: { id: attempt }, select: { ...PURCHASE_SELECT, user_id: true } });
  if (!done) return null;
  if (done.user_id !== userId) throw new PaymentRequestError('No pudimos registrar tu compra. Actualiza la página.');
  return { started: await paidPurchase(tx, userId, attempt) };
}

async function paidPurchase(tx: Tx, userId: string, id: string): Promise<Started> {
  const [row, entries, balanceCents] = await Promise.all([
    tx.payment_transactions.findUniqueOrThrow({ where: { id }, select: PURCHASE_SELECT }),
    tx.raffle_entries.findMany({ where: { payment_transaction_id: id }, orderBy: { ticket_number: 'asc' }, select: { ticket_number: true } }),
    balanceOf(tx, userId),
  ]);
  return { purchase: toPurchase(row), existing: false, paid: { numbers: entries.map((entry) => entry.ticket_number), balanceCents } };
}

/** Cobra del saldo y entrega en la misma transacción: o pasan las dos cosas o ninguna */
async function payFromBalance(tx: Tx, user: User, id: string): Promise<Settled> {
  const payment = await tx.payment_transactions.findUniqueOrThrow({ where: { id } });
  const cents = toCents(payment.amount);
  try {
    await moveBalance(tx, { userId: user.id, cents: -cents, kind: 'purchase', key: `purchase:${id}`, transactionId: id, actorId: user.id });
  } catch (error) {
    if (error instanceof BalanceError) throw new PaymentRequestError('Tu saldo no alcanza para esta compra. Recarga o paga con transferencia.');
    throw error;
  }
  const outcome = await fulfil(tx, payment, { actor: user, received: cents, instant: true });
  return { started: await paidPurchase(tx, user.id, id), outcome };
}

async function finish({ started, outcome }: Settled): Promise<Started> {
  // Ya está cobrada y entregada: un fallo aquí no debe parecer un cobro fallido
  if (outcome) await afterFulfil(outcome).catch((error) => console.error('[payments] después de cobrar con saldo', error));
  return started;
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
export async function startRafflePurchase(user: User, raffleId: string, input: RafflePurchaseInput): Promise<Started> {
  requireParticipant(user);
  const tickets = Number(input.tickets);
  if (!Number.isInteger(tickets) || tickets < 1 || tickets > MAX_TICKETS_PER_REQUEST) {
    throw new PaymentRequestError(`Puedes solicitar entre 1 y ${MAX_TICKETS_PER_REQUEST} boletos por pago.`);
  }

  if (!isUuid(raffleId)) throw new PaymentRequestError('No se encontró el sorteo seleccionado.');
  await expirePurchases(new Date(), user.id);
  const { id } = await loadPurchasableRaffle(raffleId);
  const method = await methodFor(input, 'raffles');

  try {
    return await finish(await prisma.$transaction(async (tx): Promise<Settled> => {
      // Bloquear el sorteo serializa las solicitudes del mismo sorteo (límites por usuario)
      await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${id}::uuid FOR UPDATE`;
      const repeated = await findAttempt(tx, user.id, input.balanceAttempt);
      if (repeated) return repeated;
      // El sorteo pudo cerrar o cambiar de precio mientras se esperaba el bloqueo
      const raffle = await loadPurchasableRaffle(id, tx);
      const subtotal = fromCents(toCents(raffle.ticket_price) * tickets);
      const now = new Date();

      const open = await tx.payment_transactions.findFirst({ where: { user_id: user.id, raffle_id: raffle.id, ...awaitingProof(now) }, select: PURCHASE_SELECT });
      if (open) return { started: { purchase: toPurchase(open), existing: true } };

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
          ...(input.balanceAttempt ? { id: input.balanceAttempt, status: 'pending', submitted_at: new Date() } : { status: 'awaiting', expires_at: purchaseDeadline(now, raffle.end_date) }),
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

      if (input.balanceAttempt) return payFromBalance(tx, user, transaction.id);
      return { started: { purchase: toPurchase(transaction), existing: false } };
    }, { timeout: 30_000 }));
  } catch (error) {
    toUserError(error, 'No pudimos registrar tu compra. Intenta nuevamente.');
  }
}

// ---------------------------------------------------------------------------
// Planes
// ---------------------------------------------------------------------------

export async function startPlanPurchase(user: User, planId: string, input: PlanPurchaseInput): Promise<Started> {
  requireParticipant(user);
  const id = String(planId ?? '');
  if (!isUuid(id)) throw new PaymentRequestError('El plan seleccionado no está disponible.');
  await expirePurchases(new Date(), user.id);
  const method = await methodFor(input, 'plans');

  try {
    return await finish(await prisma.$transaction(async (tx): Promise<Settled> => {
      // Serializa las solicitudes del mismo usuario
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-request:${user.id}`}))`;

      const repeated = await findAttempt(tx, user.id, input.balanceAttempt);
      if (repeated) return repeated;

      // Con el plan bloqueado no se puede editar ni eliminar mientras se registra el pago
      await tx.$queryRaw`SELECT id FROM plans WHERE id = ${id}::uuid FOR SHARE`;
      const plan = await tx.plans.findUnique({ where: { id } });
      if (!plan?.is_active) throw new PaymentRequestError('El plan seleccionado no está disponible.');
      const subtotal = fromCents(toCents(plan.price));

      const open = await tx.payment_transactions.findFirst({ where: { user_id: user.id, transaction_type: 'subscription', ...awaitingProof(new Date()) }, select: PURCHASE_SELECT });
      if (open) return { started: { purchase: toPurchase(open), existing: true } };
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
          ...(input.balanceAttempt ? { id: input.balanceAttempt, status: 'pending', submitted_at: new Date() } : { status: 'awaiting', expires_at: purchaseDeadline(new Date(), null) }),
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

      if (input.balanceAttempt) return payFromBalance(tx, user, transaction.id);
      return { started: { purchase: toPurchase(transaction), existing: false } };
    }, { timeout: 30_000 }));
  } catch (error) {
    toUserError(error, 'No pudimos registrar tu solicitud. Intenta nuevamente.');
  }
}

// ---------------------------------------------------------------------------
// Recarga de saldo
// ---------------------------------------------------------------------------

/** Registra una recarga: se paga y se revisa como cualquier transferencia, y al aprobarla se acredita lo que llegó */
export async function startTopup(user: User, input: { paymentMethodId: string; cents: number }): Promise<Started> {
  requireParticipant(user);
  const settings = await getBalanceSettings();
  if (!settings.enabled) throw new PaymentRequestError('Las recargas no están disponibles por ahora.');
  await expirePurchases(new Date(), user.id);
  const method = await loadPaymentMethod(input.paymentMethodId, 'raffles');

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`topup:${user.id}`}))`;
    const mine = { user_id: user.id, transaction_type: TOPUP };
    const open = await tx.payment_transactions.findFirst({ where: { ...mine, ...awaitingProof(new Date()) }, select: PURCHASE_SELECT });
    if (open) return { purchase: toPurchase(open), existing: true };
    if ((await tx.payment_transactions.count({ where: { ...mine, status: 'pending' } })) > 0) throw new PaymentRequestError('Ya tienes una recarga en revisión. Espera a que la verifiquemos.');

    const cents = Number(input.cents);
    const room = settings.maxCents - (await balanceOf(tx, user.id));
    if (!Number.isInteger(cents) || cents < settings.minTopupCents) throw new PaymentRequestError(`La recarga mínima es de ${formatPrice(fromCents(settings.minTopupCents))}.`);
    if (cents > room) throw new PaymentRequestError(room < settings.minTopupCents ? `Tu saldo ya está cerca del máximo de ${formatPrice(fromCents(settings.maxCents))}.` : `Puedes recargar hasta ${formatPrice(fromCents(room))}: el saldo máximo es de ${formatPrice(fromCents(settings.maxCents))}.`);

    const transaction = await tx.payment_transactions.create({
      data: {
        ...mine, payment_method_id: method.id, amount: fromCents(cents), subtotal: fromCents(cents), currency: method.config?.currency ?? 'USD', status: 'awaiting', expires_at: purchaseDeadline(new Date(), null),
        metadata: { payment_type: method.type, payment_method_name: method.name, payment_account: accountOf(method) as Prisma.InputJsonValue, requested_at: new Date().toISOString() },
      },
      select: PURCHASE_SELECT,
    });
    return { purchase: toPurchase(transaction), existing: false };
  });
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
            ...(payment.transaction_type === TOPUP ? { topup: true } : payment.raffle_id ? { raffle_id: payment.raffle_id, tickets: metadata.tickets_requested ?? 1 } : { plan_id: metadata.plan_id }),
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
