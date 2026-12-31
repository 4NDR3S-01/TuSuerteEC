'use server';

/**
 * Acciones de administración (reemplazan las escrituras que antes se hacían
 * directamente desde el navegador contra Supabase). Todas verifican el rol en el servidor.
 */

import { DRAW_ALGORITHM } from '../raffle/draw-algorithm';
import { randomInt } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { prisma, toPlain } from '../db';
import { AuthorizationError, requirePermission, type User } from '../auth/get-user';
import { isUserRole } from '../auth/roles';
import { SUSPENDED_PATH, isSuspensionCode, suspensionReason } from '../auth/suspension';
import { PasswordConfirmationError, confirmPassword } from '../auth/confirm-password';
import { recordAudit } from '../audit';
import { enrollActiveSubscribersInRaffle } from '../raffle/entries';
import { MIN_COMMITMENT_MS } from '../raffle/lifecycle';
import { raffleAudience } from '../raffle/cancel';
import { conditionChanges, conditionsNotice } from '../raffle/conditions';
import { featuredRaffles, holdsFeatured, lockFeatured } from '../raffle/featured';
import { quoted } from '../raffle/featured-text';
import { ExclusionError, excludeEntries } from '../raffle/exclude';
import { CONTACT_RESULTS, OWN_PRIZE, type ContactResult } from '../raffle/contact';
import { formatDateTime } from '../format';
import { isExact, toCents } from '../payments/money';
import { inProgress } from '../payments/purchase';
import { notify, notifyMany } from '../notify';
import { getRaffleSettings, type RaffleSettings } from '../settings';
import { imageInfo } from '../images';
import { isUuid } from '../queries/page';
import { safeStoredFileUrl } from '../uploads';
import { MAX_CAPTION, MAX_RAFFLE_PHOTOS, replaceRafflePhotos, type RafflePhoto, type RafflePhotoInput } from '../raffle/photos';
import { getEcuadorianIdError } from '../validators/ecuador-id';
import { generateReferralCode } from '../marketing/referral-code';
import type { PaymentMethodConfig, PaymentMethodType } from '../payments/types';

// Forma plana (sin unión discriminada) porque el proyecto compila con `strict: false`
type ActionResult = { success: boolean; error?: string };

/** Error de validación con mensaje apto para mostrar al usuario */
class ValidationError extends Error {}

function toDate(value: string | null | undefined, label = 'La fecha') {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new ValidationError(`${label} no es válida`);
  return date;
}

function optionalText(value: unknown, max: number, label: string) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text.length > max) throw new ValidationError(`${label} supera los ${max} caracteres`);
  return text || null;
}

function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2003') return 'No se puede eliminar porque tiene registros asociados.';
    if (error.code === 'P2025') return 'El registro no existe o ya fue eliminado.';
    if (error.code === 'P2002') return 'Ya existe un registro con ese valor.';
  }
  // Solo los errores propios se muestran tal cual; los demás pueden contener detalles internos
  if (error instanceof ValidationError || error instanceof AuthorizationError || error instanceof PasswordConfirmationError) return error.message;
  return fallback;
}

/** Ejecuta la acción con verificación de permiso y convierte los errores en `{ error }` */
async function guarded<T>(permission: Parameters<typeof requirePermission>[0], fallback: string, fn: (actor: User) => Promise<T>): Promise<MutationResult<T>> {
  let actor: User;
  try {
    actor = await requirePermission(permission);
  } catch (error) {
    return { error: errorMessage(error, 'No tienes permiso para realizar esta acción.') };
  }
  return runMutation(fallback, () => fn(actor));
}

function audit(actor: User, action: string, entityType: string, entityId: string | null, data?: Record<string, unknown>, tx?: Prisma.TransactionClient) {
  return recordAudit({ actorId: actor.id, actorRole: actor.role, action, entityType, entityId, data }, tx);
}

// ---------------------------------------------------------------------------
// Usuarios
// ---------------------------------------------------------------------------

export type TeamMemberInput = {
  fullName: string;
  email: string;
  idNumber: string;
  phoneNumber: string;
  role: 'staff' | 'admin';
  /** De quien crea la cuenta; obligatoria para dar administración */
  password?: string;
};

/** Contraseña temporal legible (sin caracteres ambiguos) con letras, números y un símbolo */
function temporaryPassword() {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  let value = '';
  for (let i = 0; i < 8; i += 1) value += letters[randomInt(letters.length)];
  for (let i = 0; i < 3; i += 1) value += digits[randomInt(digits.length)];
  return `${value}-${digits[randomInt(digits.length)]}`;
}

/**
 * Crea una cuenta del equipo (staff o admin). Se genera una contraseña temporal que se muestra
 * una sola vez al administrador; la persona debe cambiarla en su primer ingreso.
 */
export async function createTeamMember(input: TeamMemberInput): Promise<MutationResult<{ email: string; temporaryPassword: string }>> {
  const result = await guarded('users.manage', 'No se pudo crear la cuenta.', async (admin) => {
    const fullName = optionalText(input.fullName, 120, 'El nombre');
    if (!fullName || fullName.split(/\s+/).length < 2) throw new ValidationError('Escribe nombre y apellido.');
    const email = String(input.email ?? '').trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError('El correo no es válido.');
    const idNumber = String(input.idNumber ?? '').trim();
    const idError = getEcuadorianIdError(idNumber);
    if (idError) throw new ValidationError(idError);
    const phoneNumber = String(input.phoneNumber ?? '').trim();
    if (!/^\+?[0-9\s-]{7,20}$/.test(phoneNumber)) throw new ValidationError('Ingresa un teléfono válido.');
    if (input.role !== 'staff' && input.role !== 'admin') throw new ValidationError('Rol no válido.');

    if (await prisma.users.count({ where: { email } })) throw new ValidationError('Ya existe una cuenta con ese correo. Cámbiale el rol desde la lista.');
    if (await prisma.profiles.count({ where: { id_number: idNumber } })) throw new ValidationError('Ya existe una cuenta con esa cédula. Cámbiale el rol desde la lista.');

    if (input.role === 'admin') await confirmPassword(admin.id, input.password);

    const password = temporaryPassword();
    const created = await prisma.users.create({
      data: {
        email,
        password_hash: await bcrypt.hash(password, 10),
        email_verified_at: new Date(),
        must_change_password: true,
        profile: {
          create: {
            full_name: fullName,
            id_number: idNumber,
            phone_number: phoneNumber,
            email,
            address: '',
            role: input.role,
            referral_code: generateReferralCode(),
          },
        },
      },
    });
    await audit(admin, 'user.create_team_member', 'user', created.id, { email, role: input.role });
    return { email, temporaryPassword: password };
  });
  revalidatePath('/administrador', 'layout');
  return result;
}

type Tx = Prisma.TransactionClient;

/**
 * Los cambios de rol, suspensiones y eliminaciones van de uno en uno. Al llegar su turno se vuelve a comprobar que
 * quien actúa siga siendo administrador: otra persona pudo quitarle el rol mientras esperaba.
 */
async function lockAccounts(tx: Tx, actor: User, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('accounts:roles'))`;
  const self = await tx.profiles.count({ where: { id: actor.id, role: 'admin', user: { suspended_at: null } } });
  if (self === 0) throw new ValidationError('Ya no tienes permiso para hacer este cambio.');
  const target = isUuid(userId) ? await tx.profiles.findUnique({ where: { id: userId }, select: { role: true, email: true } }) : null;
  if (!target) throw new ValidationError('Esa cuenta no existe o ya fue eliminada.');
  return target;
}

async function ensureAnotherAdmin(tx: Tx, excludingUserId: string) {
  const admins = await tx.profiles.count({
    where: { role: 'admin', id: { not: excludingUserId }, user: { suspended_at: null } },
  });
  if (admins === 0) throw new ValidationError('Debe quedar al menos un administrador activo.');
}

export async function updateUserRole(userId: string, role: string, password?: string): Promise<ActionResult> {
  const result = await guarded('users.manage', 'No se pudo actualizar el rol.', async (admin) => {
    if (!isUserRole(role)) throw new ValidationError('Rol no válido');
    if (userId === admin.id) throw new ValidationError('No puedes cambiar tu propio rol.');
    if (role === 'admin') await confirmPassword(admin.id, password);

    await prisma.$transaction(async (tx) => {
      const target = await lockAccounts(tx, admin, userId);
      if (target.role === role) return;
      if (target.role === 'admin') await ensureAnotherAdmin(tx, userId);

      await tx.profiles.update({ where: { id: userId }, data: { role } });
      // Cambiar la versión de sesión obliga a iniciar sesión otra vez con el nuevo rol
      await tx.users.update({ where: { id: userId }, data: { session_version: { increment: 1 } } });
      await audit(admin, 'user.role_change', 'user', userId, { from: target.role, to: role }, tx);
    });
  });
  revalidatePath('/administrador', 'layout');
  return result.error ? { success: false, error: result.error } : { success: true };
}

/**
 * Suspende una cuenta: no puede comprar ni usar los paneles y sus sesiones abiertas se cierran.
 * Conserva sus boletos, premios y devoluciones. `code` es el motivo que verá; `detail`, una nota interna.
 */
export async function suspendUser(userId: string, code: string, detail: string | null): Promise<ActionResult> {
  const result = await guarded('users.manage', 'No se pudo suspender la cuenta.', async (admin) => {
    if (userId === admin.id) throw new ValidationError('No puedes suspender tu propia cuenta.');
    if (!isSuspensionCode(code)) throw new ValidationError('Elige el motivo de la suspensión.');
    const cleanDetail = optionalText(detail, 300, 'El detalle');

    await prisma.$transaction(async (tx) => {
      const target = await lockAccounts(tx, admin, userId);
      if (target.role === 'admin') await ensureAnotherAdmin(tx, userId);

      const now = new Date();
      const suspended = await tx.users.updateMany({
        where: { id: userId, suspended_at: null },
        data: { suspended_at: now, suspension_code: code, suspension_reason: cleanDetail, session_version: { increment: 1 } },
      });
      if (suspended.count === 0) throw new ValidationError('Esta cuenta ya está suspendida.');
      await notify(tx, {
        userId,
        title: 'Tu cuenta está suspendida',
        message: `${suspensionReason(code).message} Mientras tanto no puedes comprar. Conservas tus boletos, tus premios y tus devoluciones. Si crees que es un error, contáctanos.`,
        type: 'warning',
        actionUrl: SUSPENDED_PATH,
        email: 'essential',
        dedupeKey: `account-suspended:${userId}:${now.toISOString()}`,
      });
      await audit(admin, 'user.suspend', 'user', userId, { code, detail: cleanDetail }, tx);
    });
  });
  revalidatePath('/administrador', 'layout');
  return result.error ? { success: false, error: result.error } : { success: true };
}

export async function reactivateUser(userId: string): Promise<ActionResult> {
  const result = await guarded('users.manage', 'No se pudo reactivar la cuenta.', async (admin) => {
    const id = String(userId);
    await prisma.$transaction(async (tx) => {
      const reactivated = await tx.users.updateMany({
        where: { id, suspended_at: { not: null } },
        data: { suspended_at: null, suspension_code: null, suspension_reason: null },
      });
      if (reactivated.count === 0) throw new ValidationError('Esta cuenta no está suspendida.');
      await notify(tx, {
        userId: id,
        title: 'Tu cuenta está activa otra vez',
        message: 'Terminamos la revisión. Ya puedes usar tu cuenta con normalidad.',
        type: 'success',
        actionUrl: '/app',
        email: 'essential',
        dedupeKey: `account-reactivated:${id}:${new Date().toISOString()}`,
      });
      await audit(admin, 'user.reactivate', 'user', id, undefined, tx);
    });
  });
  revalidatePath('/administrador', 'layout');
  return result.error ? { success: false, error: result.error } : { success: true };
}

/** Quita a una persona de un solo sorteo. `refund`: hay que devolverle lo que pagó en él. */
export async function excludeFromRaffle(userId: string, raffleId: string, reason: string, refund: boolean): Promise<MutationResult> {
  const result = await guarded('users.manage', 'No se pudo excluir a la persona.', async (admin) => {
    if (!isUuid(userId) || !isUuid(raffleId)) throw new ValidationError('Elige un sorteo.');
    const cleanReason = optionalText(reason, 300, 'El motivo') ?? '';
    if (cleanReason.length < 10) throw new ValidationError('Explica el motivo (al menos 10 caracteres). La persona lo verá.');
    if (typeof refund !== 'boolean') throw new ValidationError('Indica si hay que devolver el dinero.');
    try {
      await prisma.$transaction((tx) => excludeEntries(tx, { raffleId, userId, reason: cleanReason, refund, actor: admin, now: new Date() }), { timeout: 30_000 });
    } catch (error) {
      if (error instanceof ExclusionError) throw new ValidationError(error.message);
      throw error;
    }
  });
  revalidatePath('/', 'layout');
  return result;
}

/**
 * Elimina una cuenta solo si no tiene historial (pagos, boletos, premios, planes o pagos que revisó).
 * Las cuentas con historial se suspenden para conservar la trazabilidad.
 */
export async function deleteUser(userId: string): Promise<ActionResult> {
  const result = await guarded('users.manage', 'No se pudo eliminar el usuario.', async (admin) => {
    if (userId === admin.id) throw new ValidationError('No puedes eliminar tu propia cuenta.');

    await prisma.$transaction(async (tx) => {
      const target = await lockAccounts(tx, admin, userId);
      // Bloqueada, espera a la compra que esta persona esté enviando (y la ve), y ninguna nueva puede empezar
      await tx.$queryRaw`SELECT id FROM profiles WHERE id = ${userId}::uuid FOR UPDATE`;
      const records =
        (await tx.payment_transactions.count({ where: { user_id: userId } })) +
        (await tx.raffle_entries.count({ where: { user_id: userId } })) +
        (await tx.winners.count({ where: { user_id: userId } })) +
        (await tx.subscriptions.count({ where: { user_id: userId } })) +
        (await tx.balance_movements.count({ where: { user_id: userId } })) +
        (await tx.balance_adjustments.count({ where: { user_id: userId } }));
      if (records > 0) throw new ValidationError('Esta cuenta tiene pagos, boletos, premios o planes registrados. Suspéndela en lugar de eliminarla.');
      if ((await tx.payment_transactions.count({ where: { reviewed_by: userId } })) + (await tx.payment_corrections.count({ where: { actor_id: userId } })) + (await tx.balance_adjustments.count({ where: { OR: [{ requested_by: userId }, { decided_by: userId }] } })) > 0) {
        throw new ValidationError('Esta persona revisó pagos y debe constar quién lo hizo. Suspende su cuenta en lugar de eliminarla.');
      }
      if (target.role === 'admin') await ensureAnotherAdmin(tx, userId);

      // Una cuenta de saldo sin movimientos no guarda nada
      await tx.balance_accounts.deleteMany({ where: { user_id: userId } });
      await tx.users.delete({ where: { id: userId } });
      await audit(admin, 'user.delete', 'user', userId, { email: target.email }, tx);
    });
  });
  revalidatePath('/administrador', 'layout');
  return result.error ? { success: false, error: result.error } : { success: true };
}

/** Resultado con la misma forma que devolvía Supabase (`{ error }`), para minimizar cambios en la UI */
type MutationResult<T = void> = { error: string | null; data?: T };

async function runMutation<T>(fallback: string, fn: () => Promise<T>): Promise<MutationResult<T>> {
  try {
    const data = await fn();
    return { error: null, data };
  } catch (error) {
    console.error(`[admin] ${fallback}:`, error);
    return { error: errorMessage(error, fallback) };
  }
}

// ---------------------------------------------------------------------------
// Planes
// ---------------------------------------------------------------------------

export type PlanInput = {
  name: string;
  description: string | null;
  price: number;
  currency: string;
  interval: string;
  benefits: string[] | null;
  max_concurrent_raffles: number | null;
  show_raffles_limit?: boolean;
  raffles_limit_message?: string | null;
  is_active: boolean;
};

function planData(input: PlanInput) {
  const name = optionalText(input.name, 80, 'El nombre');
  if (!name) throw new ValidationError('El nombre del plan es requerido');
  const price = Number(input.price);
  if (!Number.isFinite(price) || price <= 0 || price > 100_000 || !isExact(price)) throw new ValidationError('El precio no es válido');
  const maxConcurrent = input.max_concurrent_raffles === null || input.max_concurrent_raffles === undefined ? null : Number(input.max_concurrent_raffles);
  if (maxConcurrent !== null && (!Number.isInteger(maxConcurrent) || maxConcurrent < 1)) {
    throw new ValidationError('El límite de sorteos simultáneos debe ser un número entero mayor que cero');
  }
  const benefits = Array.isArray(input.benefits)
    ? input.benefits.map((benefit) => String(benefit).trim()).filter(Boolean).slice(0, 20)
    : null;

  return {
    name,
    description: optionalText(input.description, 500, 'La descripción'),
    price: Math.round(price * 100) / 100,
    currency: /^[A-Z]{3}$/.test(String(input.currency ?? '').toUpperCase()) ? String(input.currency).toUpperCase() : 'USD',
    interval: input.interval === 'year' ? 'year' : 'month',
    benefits: benefits ?? Prisma.DbNull,
    max_concurrent_raffles: maxConcurrent,
    show_raffles_limit: Boolean(input.show_raffles_limit),
    raffles_limit_message: optionalText(input.raffles_limit_message, 200, 'El mensaje'),
    is_active: Boolean(input.is_active),
  };
}

/** Dos planes a la venta con el mismo nombre no se distinguen al comprar */
async function assertPlanName(name: string, exceptId?: string) {
  const repeated = await prisma.plans.count({ where: { name: { equals: name, mode: 'insensitive' }, is_active: true, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (repeated > 0) throw new ValidationError(`Ya hay un plan activo que se llama «${name}». Usa otro nombre.`);
}

function revalidatePlans() {
  revalidatePath('/administrador', 'layout');
  revalidatePath('/app', 'layout');
  revalidatePath('/');
}

export async function createPlan(input: PlanInput): Promise<MutationResult> {
  const result = await guarded('plans.manage', 'Error al crear el plan', async (actor) => {
    const data = planData(input);
    if (data.is_active) await assertPlanName(data.name);
    const plan = await prisma.plans.create({ data });
    await audit(actor, 'plan.create', 'plan', plan.id, { name: plan.name, price: plan.price });
  });
  revalidatePlans();
  return result;
}

export async function updatePlan(planId: string, input: PlanInput): Promise<MutationResult> {
  const result = await guarded('plans.manage', 'Error al actualizar el plan', async (actor) => {
    const before = await prisma.plans.findUniqueOrThrow({ where: { id: String(planId) } });
    const data = planData(input);
    if (data.is_active) await assertPlanName(data.name, planId);
    // Un plan que no se vende no puede ser el destacado
    await prisma.plans.update({ where: { id: planId }, data: { ...data, ...(data.is_active ? {} : { is_featured: false }) } });
    // El precio de las suscripciones vigentes no cambia: se aplica en la próxima compra
    await audit(actor, 'plan.update', 'plan', planId, { price_before: before.price, price_after: data.price });
  });
  revalidatePlans();
  return result;
}

export async function setPlanActive(planId: string, isActive: boolean): Promise<MutationResult> {
  const result = await guarded('plans.manage', 'Error al cambiar el estado del plan', async (actor) => {
    if (isActive) {
      const { name } = await prisma.plans.findUniqueOrThrow({ where: { id: String(planId) }, select: { name: true } });
      await assertPlanName(name, planId);
    }
    await prisma.plans.update({ where: { id: String(planId) }, data: { is_active: Boolean(isActive), ...(isActive ? {} : { is_featured: false }) } });
    await audit(actor, isActive ? 'plan.activate' : 'plan.deactivate', 'plan', planId);
  });
  revalidatePlans();
  return result;
}

/** Solo un plan puede estar destacado a la vez */
export async function setPlanFeatured(planId: string, isFeatured: boolean): Promise<MutationResult> {
  const result = await guarded('plans.manage', 'Error al cambiar el estado de destacado', async (actor) => {
    if (isFeatured && !(await prisma.plans.findUniqueOrThrow({ where: { id: String(planId) }, select: { is_active: true } })).is_active) {
      throw new ValidationError('Activa el plan antes de destacarlo: ahora nadie puede comprarlo.');
    }
    await prisma.$transaction([
      ...(isFeatured ? [prisma.plans.updateMany({ where: { id: { not: String(planId) } }, data: { is_featured: false } })] : []),
      prisma.plans.update({ where: { id: String(planId) }, data: { is_featured: Boolean(isFeatured) } }),
    ]);
    await audit(actor, 'plan.featured', 'plan', planId, { is_featured: Boolean(isFeatured) });
  });
  revalidatePlans();
  return result;
}

export async function duplicatePlan(planId: string): Promise<MutationResult> {
  const result = await guarded('plans.manage', 'Error al duplicar el plan', async (actor) => {
    const plan = await prisma.plans.findUniqueOrThrow({ where: { id: String(planId) } });
    const copy = await prisma.plans.create({
      data: {
        name: `${plan.name} (Copia)`,
        description: plan.description,
        price: plan.price,
        currency: plan.currency,
        interval: plan.interval,
        benefits: plan.benefits ?? Prisma.DbNull,
        max_concurrent_raffles: plan.max_concurrent_raffles,
        show_raffles_limit: plan.show_raffles_limit,
        raffles_limit_message: plan.raffles_limit_message,
        is_active: false, // Por defecto inactivo
      },
    });
    await audit(actor, 'plan.duplicate', 'plan', copy.id, { source: planId });
  });
  revalidatePlans();
  return result;
}

export async function deletePlan(planId: string): Promise<MutationResult> {
  const result = await guarded('plans.manage', 'Error al eliminar el plan', async (actor) => {
    await prisma.$transaction(async (tx) => {
      // Espera a quien lo esté pagando en este momento, y entonces ve su pago
      await tx.$queryRaw`SELECT id FROM plans WHERE id = ${String(planId)}::uuid FOR UPDATE`;
      const subscriptions = await tx.subscriptions.count({ where: { plan_id: planId } });
      const pendingPayments = await tx.payment_transactions.count({ where: { transaction_type: 'subscription', status: { in: ['awaiting', 'pending'] }, metadata: { path: ['plan_id'], equals: planId } } });
      if (subscriptions > 0 || pendingPayments > 0) {
        throw new ValidationError('Este plan tiene suscripciones o pagos registrados. Desactívalo en lugar de eliminarlo.');
      }
      await tx.plans.delete({ where: { id: planId } });
      await audit(actor, 'plan.delete', 'plan', planId, undefined, tx);
    });
  });
  revalidatePlans();
  return result;
}

// ---------------------------------------------------------------------------
// Ganadores (seguimiento de premios: staff y admin)
// ---------------------------------------------------------------------------

function revalidateWinners() {
  revalidatePath('/administrador', 'layout');
  revalidatePath('/staff', 'layout');
  revalidatePath('/');
}

/** Nadie del equipo gestiona su propio premio */
async function requireOthersPrize(winnerId: string, actor: User) {
  if (!isUuid(winnerId)) throw new ValidationError('Premio no encontrado.');
  const winner = await prisma.winners.findUnique({ where: { id: winnerId }, select: { user_id: true } });
  if (!winner) throw new ValidationError('Premio no encontrado.');
  if (winner.user_id === actor.id) throw new ValidationError(OWN_PRIZE);
}

/** Registra un intento de contacto. Solo haber hablado con la persona cuenta como contacto. */
export async function registerContact(winnerId: string, result: ContactResult, note: string | null): Promise<MutationResult> {
  const outcome = await guarded('winners.manage', 'No se pudo registrar el contacto', async (actor) => {
    if (!Object.hasOwn(CONTACT_RESULTS, String(result))) throw new ValidationError('Elige el resultado del contacto.');
    const cleanNote = optionalText(note, 1000, 'La nota');
    await requireOthersPrize(winnerId, actor);
    await prisma.$transaction(async (tx) => {
      const updated = await tx.winners.updateMany({
        where: { id: winnerId, status: { in: ['pending_contact', 'contacted', 'accepted'] } },
        data: { contact_attempts: { increment: 1 }, ...(result === 'spoke' ? { contacted_at: new Date() } : {}) },
      });
      if (updated.count === 0) throw new ValidationError('Este premio ya fue entregado o pasó a un suplente.');
      // Quien ya aceptó conserva ese estado
      if (result === 'spoke') await tx.winners.updateMany({ where: { id: winnerId, status: 'pending_contact' }, data: { status: 'contacted' } });
      await tx.winner_contacts.create({ data: { winner_id: winnerId, actor_id: actor.id, result, note: cleanNote } });
      await audit(actor, 'winner.contact', 'winner', winnerId, { result }, tx);
    });
  });
  revalidateWinners();
  return outcome;
}

export async function markWinnerDelivered(winnerId: string, notes: string | null, deliveryPhotoUrl: string | null): Promise<MutationResult> {
  const result = await guarded('winners.manage', 'No se pudo actualizar el estado', async (actor) => {
    const cleanNotes = optionalText(notes, 1000, 'Las notas');
    const photo = deliveryPhotoUrl ? safeStoredFileUrl(deliveryPhotoUrl, 'winners-photos') : null;
    if (deliveryPhotoUrl && !photo) throw new ValidationError('La foto de entrega no es válida.');
    await requireOthersPrize(winnerId, actor);
    const delivered = await prisma.winners.updateMany({
      where: { id: String(winnerId), status: 'accepted' },
      data: {
        status: 'prize_delivered',
        delivered_at: new Date(),
        delivery_photo_url: photo,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
      },
    });
    if (delivered.count === 0) throw new ValidationError('Primero debe constar que la persona aceptó el premio.');
    await audit(actor, 'winner.delivered', 'winner', winnerId, { photo });
  });
  revalidateWinners();
  return result;
}

export async function setWinnerTestimonial(winnerId: string, testimonial: string): Promise<MutationResult> {
  const result = await guarded('winners.manage', 'No se pudo agregar el testimonio', async (actor) => {
    const text = optionalText(testimonial, 600, 'El testimonio');
    await requireOthersPrize(winnerId, actor);
    await prisma.winners.update({ where: { id: String(winnerId) }, data: { testimonial: text } });
    await audit(actor, 'winner.testimonial', 'winner', winnerId);
  });
  revalidateWinners();
  return result;
}

// ---------------------------------------------------------------------------
// Sorteos
// ---------------------------------------------------------------------------

const ENTRY_MODES = ['subscribers_only', 'tickets_only', 'hybrid'];
const PRIZE_CATEGORIES = ['electronics', 'vehicles', 'travel', 'cash', 'home', 'entertainment', 'sports', 'other'];

/**
 * Cambios que hace una persona: publicar o volver a borrador. Desde el fin de la venta,
 * el proceso automático lleva el sorteo (ver `raffle/lifecycle.ts`).
 */
const RAFFLE_TRANSITIONS: Record<string, string[]> = { draft: ['active'], active: ['draft'] };

export type RaffleInput = {
  title: string;
  description: string | null;
  prize_description: string;
  prize_category: string | null;
  /** En orden: la primera es la principal. Las medidas las calcula el servidor */
  photos: RafflePhotoInput[];
  /** Monto en dinero que recibe cada ganador; solo con la categoría de dinero */
  cash_amount?: number | null;
  start_date: string | null;
  end_date: string | null;
  draw_date: string | null;
  entry_mode: string;
  total_winners: number;
  max_entries_per_user: number | null;
  is_trending?: boolean;
  ticket_price?: number | null;
  /** Meta de boletos pagados; el público solo ve el porcentaje */
  min_tickets?: number | null;
  /** Meta de dinero en dólares, neta de descuentos y devoluciones */
  min_amount?: number | null;
  /** Solo para la calculadora del administrador */
  prize_cost?: number | null;
  extra_costs?: number | null;
  terms?: string | null;
  status?: string;
  /** `updated_at` del sorteo al abrir el formulario, para no sobrescribir un cambio posterior */
  version?: string;
  /** Sorteos que la persona aceptó quitar de destacado para poner este */
  replaces_featured?: string[];
};

function optionalAmount(value: unknown, label: string) {
  if (value === null || value === undefined || value === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) throw new ValidationError(`${label} no es válido`);
  return Math.round(amount * 100) / 100;
}

/** `finished`: un sorteo antiguo ya realizado puede no tener fechas; aun así se corrigen sus textos */
function raffleData(input: RaffleInput, finished = false) {
  const title = optionalText(input.title, 120, 'El título');
  if (!title) throw new ValidationError('El título es requerido');
  const prizeDescription = optionalText(input.prize_description, 500, 'La descripción del premio');
  if (!prizeDescription) throw new ValidationError('La descripción del premio es requerida');
  if (!ENTRY_MODES.includes(input.entry_mode)) throw new ValidationError('Modalidad de participación no válida');

  const totalWinners = Number(input.total_winners);
  if (!Number.isInteger(totalWinners) || totalWinners < 1 || totalWinners > 1000) {
    throw new ValidationError('La cantidad de ganadores debe ser un número entero entre 1 y 1000');
  }

  const maxEntries = input.max_entries_per_user ? Number(input.max_entries_per_user) : null;
  if (maxEntries !== null && (!Number.isInteger(maxEntries) || maxEntries < 1)) {
    throw new ValidationError('El máximo de participaciones por usuario debe ser un entero mayor que cero');
  }

  const rawPrice = input.ticket_price;
  const ticketPrice = rawPrice === null || rawPrice === undefined || String(rawPrice) === '' ? null : Number(rawPrice);
  if (ticketPrice !== null && (!Number.isFinite(ticketPrice) || ticketPrice <= 0 || ticketPrice > 10_000)) {
    throw new ValidationError('El precio del boleto no es válido');
  }
  if (input.entry_mode !== 'subscribers_only' && !ticketPrice) {
    throw new ValidationError('Los sorteos con venta de boletos necesitan un precio por boleto');
  }

  const minTickets = input.entry_mode === 'subscribers_only' || !input.min_tickets ? null : Number(input.min_tickets);
  if (minTickets !== null && (!Number.isInteger(minTickets) || minTickets < 1 || minTickets > 1_000_000)) {
    throw new ValidationError('La meta mínima debe ser un número entero de boletos');
  }

  const minAmount = input.entry_mode === 'subscribers_only' ? null : optionalAmount(input.min_amount, 'La meta de dinero');

  const startDate = toDate(input.start_date, 'La fecha de inicio');
  const endDate = toDate(input.end_date, 'La fecha de cierre');
  const drawDate = toDate(input.draw_date, 'La fecha del sorteo');
  if (!finished && (!endDate || !drawDate)) throw new ValidationError('Indica la fecha de cierre y la fecha del sorteo');
  if (startDate && endDate && startDate >= endDate) throw new ValidationError('La fecha de inicio debe ser anterior al cierre');
  if (endDate && drawDate && endDate > drawDate) throw new ValidationError('El sorteo debe realizarse después del cierre de participaciones');

  const prizeCategory = PRIZE_CATEGORIES.includes(String(input.prize_category)) ? String(input.prize_category) : 'other';
  const cashAmount = prizeCategory === 'cash' ? optionalAmount(input.cash_amount, 'El monto del premio') : null;
  if (cashAmount === 0) throw new ValidationError('El monto del premio no es válido');

  return {
    title,
    description: optionalText(input.description, 3000, 'La descripción'),
    prize_description: prizeDescription,
    prize_category: prizeCategory,
    cash_amount: cashAmount,
    start_date: startDate,
    end_date: endDate,
    draw_date: drawDate,
    entry_mode: input.entry_mode,
    total_winners: totalWinners,
    max_entries_per_user: maxEntries,
    is_trending: Boolean(input.is_trending),
    ticket_price: input.entry_mode === 'subscribers_only' ? null : Math.round(ticketPrice! * 100) / 100,
    min_tickets: minTickets,
    min_amount_cents: minAmount ? toCents(minAmount) : null,
    prize_cost: optionalAmount(input.prize_cost, 'El costo del premio'),
    extra_costs: optionalAmount(input.extra_costs, 'El valor de otros gastos'),
    terms: optionalText(input.terms, 5000, 'Las condiciones'),
  };
}

/**
 * Valida las fotos y calcula sus medidas en el servidor. `known` son las fotos que el sorteo ya tenía:
 * una foto anterior sin cambios se conserva aunque no sea de nuestras subidas; solo las nuevas se validan.
 */
async function rafflePhotos(value: unknown, known: ReadonlySet<string> = new Set()): Promise<RafflePhoto[]> {
  const list = Array.isArray(value) ? (value as Array<Partial<RafflePhotoInput> | null>) : [];
  if (list.length > MAX_RAFFLE_PHOTOS) throw new ValidationError(`Puedes subir hasta ${MAX_RAFFLE_PHOTOS} fotos por sorteo.`);

  const seen = new Set<string>();
  const photos: RafflePhotoInput[] = list.map((photo) => {
    const url = typeof photo?.url === 'string' ? photo.url : '';
    if (!known.has(url) && !safeStoredFileUrl(url, 'raffle-prizes')) throw new ValidationError('Una de las fotos no es válida: súbela de nuevo.');
    if (seen.has(url)) throw new ValidationError('Una foto está repetida.');
    seen.add(url);
    return { url, caption: optionalText(photo?.caption, MAX_CAPTION, 'El texto de la foto') };
  });

  return Promise.all(photos.map(async (photo) => {
    const info = await imageInfo(photo.url, 'raffle-prizes');
    if (!info && !known.has(photo.url)) throw new ValidationError('Una de las fotos no es válida: súbela de nuevo.');
    return { ...photo, width: info?.width ?? null, height: info?.height ?? null, transparent: info?.transparent ?? false };
  }));
}

const photoSummary = (photos: Array<{ url: string; caption: string | null }>) => photos.map(({ url, caption }) => ({ url, caption }));

type Publishable = { entry_mode: string; ticket_price: number | null; min_tickets: number | null; min_amount_cents: number | null; end_date: Date | null; draw_date: Date | null };

/** Entre el cierre y el sorteo debe caber la revisión de pagos y la publicación previa del compromiso */
function assertDrawGap(raffle: Publishable, reviewHours: number) {
  const gap = reviewHours * 3_600_000 + MIN_COMMITMENT_MS;
  if (raffle.draw_date!.getTime() - raffle.end_date!.getTime() < gap) {
    throw new ValidationError(`Deja al menos ${gap / 3_600_000} horas entre el cierre y el sorteo: es el tiempo para revisar los últimos pagos.`);
  }
}

/** Comprueba que el sorteo esté completo y devuelve los plazos y las reglas que conservará aunque cambien después */
function publishData(raffle: Publishable, settings: RaffleSettings) {
  if (!raffle.end_date || !raffle.draw_date) throw new ValidationError('Indica la fecha de cierre y la fecha del sorteo.');
  if (raffle.end_date <= new Date()) throw new ValidationError('La fecha de cierre ya pasó. Actualízala antes de activar el sorteo.');
  if (raffle.entry_mode !== 'subscribers_only') {
    if (!raffle.ticket_price) throw new ValidationError('Configura el precio del boleto antes de activar el sorteo.');
    if (!raffle.min_tickets) throw new ValidationError('Indica la meta mínima de boletos antes de publicar el sorteo.');
    if (!raffle.min_amount_cents) throw new ValidationError('Indica la meta de dinero antes de publicar el sorteo.');
  }
  assertDrawGap(raffle, settings.reviewHours);
  return { review_hours: settings.reviewHours, postpone_days: settings.postponeDays, claim_days: settings.claimDays, draw_algorithm: DRAW_ALGORITHM, published_at: new Date() };
}

type RaffleData = ReturnType<typeof raffleData>;

/** Los formularios envían fechas con precisión de minutos: se comparan a esa resolución */
function minuteOf(date: Date | null | undefined) {
  return date ? Math.floor(date.getTime() / 60_000) : null;
}

/**
 * Con participaciones o pagos registrados, las condiciones que el participante aceptó no pueden
 * empeorar: no se cambia la modalidad, el precio ni el premio, no se reducen ganadores ni límites
 * y las fechas solo pueden postergarse.
 */
function assertSafeRaffleChange(before: Prisma.rafflesGetPayload<object>, after: RaffleData, hasParticipants: boolean) {
  if (before.status === 'drawn' || before.status === 'completed') {
    const changed = (['entry_mode', 'ticket_price', 'total_winners', 'prize_description', 'cash_amount', 'max_entries_per_user'] as const)
      .some((field) => before[field] !== after[field]);
    if (changed || minuteOf(before.end_date) !== minuteOf(after.end_date) || minuteOf(before.draw_date) !== minuteOf(after.draw_date)) {
      throw new ValidationError('El sorteo ya se ejecutó: solo puedes editar textos e imagen.');
    }
    return;
  }

  if (!hasParticipants && !['verifying', 'closed'].includes(before.status)) return;

  if (before.entry_mode !== after.entry_mode) throw new ValidationError('No puedes cambiar la modalidad: ya hay participaciones.');
  if (before.ticket_price !== after.ticket_price) throw new ValidationError('No puedes cambiar el precio del boleto: ya hay participaciones o pagos.');
  if (before.prize_description !== after.prize_description || (before.prize_category ?? 'other') !== after.prize_category || before.cash_amount !== after.cash_amount) {
    throw new ValidationError('No puedes cambiar el premio: ya hay participaciones o pagos.');
  }
  if (after.total_winners < before.total_winners || (before.status === 'closed' && after.total_winners !== before.total_winners)) {
    throw new ValidationError('No puedes reducir la cantidad de ganadores (ni cambiarla tras el cierre).');
  }
  if (before.min_tickets !== after.min_tickets && (!before.min_tickets || !after.min_tickets || after.min_tickets > before.min_tickets)) {
    throw new ValidationError('Con participaciones, la meta mínima solo puede bajar.');
  }
  if (before.min_amount_cents !== after.min_amount_cents && (!before.min_amount_cents || !after.min_amount_cents || after.min_amount_cents > before.min_amount_cents)) {
    throw new ValidationError(before.min_amount_cents ? 'Con participaciones, la meta de dinero solo puede bajar.' : 'Este sorteo se publicó con meta solo de boletos: ya no se le puede agregar una de dinero.');
  }
  if (before.max_entries_per_user === null && after.max_entries_per_user !== null) {
    throw new ValidationError('No puedes imponer un límite de participaciones cuando ya hay participaciones.');
  }
  if (before.max_entries_per_user && after.max_entries_per_user && after.max_entries_per_user < before.max_entries_per_user) {
    throw new ValidationError('No puedes reducir el límite de participaciones por usuario.');
  }
  if (minuteOf(before.start_date) !== minuteOf(after.start_date)) throw new ValidationError('No puedes cambiar la fecha de inicio.');
  if (minuteOf(after.end_date)! < minuteOf(before.end_date)!) throw new ValidationError('La fecha de cierre solo puede postergarse.');
  if (minuteOf(after.draw_date)! < minuteOf(before.draw_date)!) throw new ValidationError('La fecha del sorteo solo puede postergarse.');
  if (['verifying', 'closed'].includes(before.status) && minuteOf(before.end_date) !== minuteOf(after.end_date)) {
    throw new ValidationError('La venta ya terminó: no puedes cambiar la fecha de cierre.');
  }
}

function revalidateRaffles(raffleId?: string) {
  revalidatePath('/administrador', 'layout');
  revalidatePath('/app', 'layout');
  revalidatePath('/sorteos');
  revalidatePath('/');
  if (raffleId) {
    revalidatePath(`/app/sorteos/${raffleId}`);
    revalidatePath(`/sorteos/${raffleId}`);
    revalidatePath(`/resultados/${raffleId}`);
  }
}

async function raffleHasParticipants(raffleId: string, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const [entries, payments] = await Promise.all([
    db.raffle_entries.count({ where: { raffle_id: raffleId } }),
    db.payment_transactions.count({ where: { raffle_id: raffleId, OR: [{ status: { in: ['approved', 'completed'] } }, ...inProgress(new Date()).OR] } }),
  ]);
  return entries + payments > 0;
}

/** Lo que hace falta alrededor del sorteo para venderlo: cómo cobrar y un título que no se confunda con otro en curso */
async function assertSellable(db: Tx | typeof prisma, raffle: { id?: string; title: string; entry_mode: string }) {
  await assertTitle(db, raffle);
  if (raffle.entry_mode === 'subscribers_only') return;
  const methods = await db.payment_methods.count({ where: { is_active: true, config: { path: ['scopes'], array_contains: ['raffles'] } } });
  if (methods === 0) throw new ValidationError('No hay ninguna forma de pago activa para boletos: nadie podría comprar. Agrégala en Ajustes → Cobros y vuelve a publicar.');
}

async function assertTitle(db: Tx | typeof prisma, raffle: { id?: string; title: string }) {
  const repeated = await db.raffles.count({ where: { title: { equals: raffle.title, mode: 'insensitive' }, status: { in: ['active', 'verifying', 'closed'] }, ...(raffle.id ? { id: { not: raffle.id } } : {}) } });
  if (repeated > 0) throw new ValidationError(`Ya hay un sorteo en curso que se llama «${raffle.title}». Cambia el título para que no se confundan.`);
}

/** Deja este sorteo como único destacado. Si hay otro que la persona no aceptó reemplazar, no se guarda nada. */
async function takeFeatured(tx: Prisma.TransactionClient, actor: User, raffle: { id: string; title: string }, accepted: unknown) {
  const others = await featuredRaffles(raffle.id, tx);
  const agreed: unknown[] = Array.isArray(accepted) ? accepted : [];
  const unseen = others.filter((other) => !agreed.includes(other.id));
  if (unseen.length > 0) throw new ValidationError(`${quoted(unseen)} ya está como destacado y solo puede haber uno. Recarga la página para elegir si lo reemplazas.`);
  for (const other of others) {
    await tx.raffles.update({ where: { id: other.id }, data: { is_trending: false } });
    await audit(actor, 'raffle.update', 'raffle', other.id, { changes: { is_trending: { from: true, to: false } }, replacedBy: raffle.title }, tx);
  }
}

export async function createRaffle(input: RaffleInput): Promise<MutationResult<{ id: string }>> {
  const result = await guarded('raffles.manage', 'Error al crear el sorteo', async (actor) => {
    const status = input.status === 'active' ? 'active' : 'draft';
    const data = raffleData(input);
    const deadlines = status === 'active' ? publishData(data, await getRaffleSettings()) : {};
    if (status === 'active') await assertSellable(prisma, data);
    const photos = await rafflePhotos(input.photos);
    const raffle = await prisma.$transaction(async (tx) => {
      if (data.is_trending) await lockFeatured(tx);
      const created = await tx.raffles.create({ data: { ...data, ...deadlines, status, image_url: photos[0]?.url ?? null } });
      await replaceRafflePhotos(tx, created.id, photos);
      if (created.is_trending && status === 'active') await takeFeatured(tx, actor, created, input.replaces_featured);
      return created;
    });
    await audit(actor, 'raffle.create', 'raffle', raffle.id, { title: raffle.title, status });
    if (status === 'active') await enrollActiveSubscribersInRaffle(raffle.id);
    return { id: raffle.id };
  });
  revalidateRaffles();
  return result;
}

export async function updateRaffle(raffleId: string, input: RaffleInput): Promise<MutationResult> {
  const result = await guarded('raffles.manage', 'Error al actualizar el sorteo', async (actor) => {
    const current = await prisma.raffles.findUnique({ where: { id: String(raffleId) }, select: { status: true, image_url: true, photos: { select: { url: true } } } });
    const data = raffleData(input, ['drawn', 'completed'].includes(current?.status ?? ''));
    // Los archivos se leen antes de abrir la transacción
    const photos = await rafflePhotos(input.photos, new Set([...(current?.photos.map((photo) => photo.url) ?? []), ...(current?.image_url ? [current.image_url] : [])]));
    const raffle = await prisma.$transaction(async (tx) => {
      if (data.is_trending) await lockFeatured(tx);
      // Bloqueado: el proceso automático puede estar cerrando este mismo sorteo
      await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${String(raffleId)}::uuid FOR UPDATE`;
      const before = await tx.raffles.findUniqueOrThrow({ where: { id: String(raffleId) } });
      if (before.status === 'canceled') throw new ValidationError('El sorteo está cancelado y ya no se puede editar.');
      if (input.version && input.version !== before.updated_at.toISOString()) {
        throw new ValidationError('El sorteo cambió mientras lo editabas. Recarga la página y vuelve a intentarlo.');
      }
      const hasParticipants = await raffleHasParticipants(raffleId, tx);
      assertSafeRaffleChange(before, data, hasParticipants);
      const datesChanged = minuteOf(before.end_date) !== minuteOf(data.end_date) || minuteOf(before.draw_date) !== minuteOf(data.draw_date);
      if (before.status === 'active') {
        const settings = await getRaffleSettings();
        const reviewHours = before.review_hours ?? settings.reviewHours;
        // Sin participantes se puede cambiar todo, pero lo publicado debe seguir siendo publicable
        if (!hasParticipants) publishData(data, { ...settings, reviewHours });
        else if (datesChanged) assertDrawGap(data, reviewHours);
      }

      if (holdsFeatured(before.status) && before.title !== data.title) await assertTitle(tx, { id: raffleId, title: data.title });

      const beforePhotos = photoSummary(await tx.raffle_photos.findMany({ where: { raffle_id: raffleId }, orderBy: { position: 'asc' }, select: { url: true, caption: true } }));
      const afterPhotos = photoSummary(photos);
      const photosChanged = JSON.stringify(beforePhotos) !== JSON.stringify(afterPhotos);
      const updated = await tx.raffles.update({ where: { id: raffleId }, data: { ...data, image_url: photos[0]?.url ?? null } });
      if (photosChanged) await replaceRafflePhotos(tx, raffleId, photos);
      if (updated.is_trending && !before.is_trending && holdsFeatured(before.status)) await takeFeatured(tx, actor, updated, input.replaces_featured);
      const changes: Record<string, { from: unknown; to: unknown }> = Object.fromEntries(
        (Object.keys(data) as Array<keyof RaffleData>)
          .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(data[key]))
          .map((key) => [key, { from: before[key], to: data[key] }]),
      );
      if (photosChanged) changes.photos = { from: beforePhotos, to: afterPhotos };
      const conditions = hasParticipants && ['active', 'verifying', 'closed'].includes(before.status) ? conditionChanges(before, updated) : [];
      if (conditions.length > 0) {
        await notifyMany(tx, await raffleAudience(tx, raffleId), {
          title: 'Cambió un sorteo en el que participas',
          message: `Cambiamos "${updated.title}". ${conditionsNotice(conditions)} Tus boletos siguen valiendo.`,
          actionUrl: `/sorteos/${raffleId}`,
          email: 'raffles',
          dedupeKey: `raffle-changed:${raffleId}:${updated.updated_at.toISOString()}`,
          expiresAt: data.draw_date,
        });
      }
      await recordAudit({ actorId: actor.id, actorRole: actor.role, action: 'raffle.update', entityType: 'raffle', entityId: raffleId, data: { changes } }, tx);
      return updated;
    }, { timeout: 60_000 });
    // Si el sorteo activo pasa a aceptar suscriptores, inscribirlos
    if (raffle.status === 'active') await enrollActiveSubscribersInRaffle(raffle.id);
  });
  revalidateRaffles(raffleId);
  return result;
}

export async function setRaffleStatus(raffleId: string, status: string, replacesFeatured: string[] = []): Promise<MutationResult> {
  const result = await guarded('raffles.manage', 'Error al cambiar el estado', async (actor) => {
    await prisma.$transaction(async (tx) => {
      if (status === 'active') await lockFeatured(tx);
      // Con el sorteo bloqueado no puede entrar una compra entre la comprobación y el cambio
      await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${String(raffleId)}::uuid FOR UPDATE`;
      const raffle = await tx.raffles.findUniqueOrThrow({ where: { id: raffleId } });
      if (!(RAFFLE_TRANSITIONS[raffle.status] ?? []).includes(status)) {
        throw new ValidationError('El sistema cierra, sortea y finaliza los sorteos en sus fechas; este cambio no se hace a mano.');
      }
      const deadlines = status === 'active' ? publishData(raffle, await getRaffleSettings()) : {};
      if (status === 'active') await assertSellable(tx, raffle);
      if (status === 'draft' && (await raffleHasParticipants(raffleId, tx))) {
        throw new ValidationError('No puedes volver a borrador un sorteo con participaciones o pagos.');
      }
      await tx.raffles.update({ where: { id: raffleId }, data: { status, ...deadlines } });
      if (status === 'active' && raffle.is_trending) await takeFeatured(tx, actor, raffle, replacesFeatured);
      await audit(actor, 'raffle.status_change', 'raffle', raffleId, { from: raffle.status, to: status }, tx);
    });

    // Al activar un sorteo, los suscriptores activos participan automáticamente
    if (status === 'active') await enrollActiveSubscribersInRaffle(raffleId);
  });
  revalidateRaffles(raffleId);
  return result;
}

export async function deleteRaffle(raffleId: string): Promise<MutationResult> {
  const result = await guarded('raffles.manage', 'Error al eliminar el sorteo', async (actor) => {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM raffles WHERE id = ${String(raffleId)}::uuid FOR UPDATE`;
      const raffle = await tx.raffles.findUniqueOrThrow({ where: { id: raffleId }, select: { status: true, title: true } });
      // También los pagos rechazados: son el registro de ese dinero
      const records = (await tx.raffle_entries.count({ where: { raffle_id: raffleId } })) + (await tx.payment_transactions.count({ where: { raffle_id: raffleId } }));
      if (raffle.status !== 'draft' || records > 0) {
        throw new ValidationError('Solo puedes eliminar sorteos en borrador y sin participaciones ni pagos.');
      }
      await tx.raffles.delete({ where: { id: raffleId } });
      await audit(actor, 'raffle.delete', 'raffle', raffleId, { title: raffle.title }, tx);
    });
  });
  revalidateRaffles();
  return result;
}

// ---------------------------------------------------------------------------
// Eventos en vivo (staff y admin)
// ---------------------------------------------------------------------------

export type LiveEventInput = {
  title: string;
  description: string | null;
  start_at: string;
  countdown_start_at: string | null;
  stream_url: string | null;
  raffle_id: string | null;
  is_visible: boolean;
};

function safeHttpUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(String(value));
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
    return url.toString();
  } catch {
    throw new ValidationError('El enlace de la transmisión debe ser una URL http(s) válida');
  }
}

function liveEventData(input: LiveEventInput) {
  const title = optionalText(input.title, 120, 'El título');
  if (!title) throw new ValidationError('El título es requerido');
  const startAt = toDate(input.start_at, 'La fecha de inicio');
  if (!startAt) throw new ValidationError('La fecha de inicio no es válida');
  const countdownStart = toDate(input.countdown_start_at, 'El inicio de la cuenta regresiva');
  if (countdownStart && countdownStart > startAt) throw new ValidationError('La cuenta regresiva debe empezar antes del evento');

  return {
    title,
    description: optionalText(input.description, 1000, 'La descripción'),
    start_at: startAt,
    countdown_start_at: countdownStart,
    stream_url: safeHttpUrl(input.stream_url),
    raffle_id: input.raffle_id || null,
    is_visible: Boolean(input.is_visible),
  };
}

/** Un sorteo tiene una sola transmisión pendiente, y no se anuncia uno cancelado */
async function assertEventRaffle(raffleId: string | null, exceptId?: string) {
  if (!raffleId) return;
  const raffle = isUuid(raffleId) ? await prisma.raffles.findUnique({ where: { id: raffleId }, select: { status: true, title: true } }) : null;
  if (!raffle) throw new ValidationError('El sorteo elegido ya no existe.');
  if (raffle.status === 'canceled') throw new ValidationError('Ese sorteo está cancelado: elige otro.');
  const other = await prisma.live_events.count({ where: { raffle_id: raffleId, status: { in: ['scheduled', 'live'] }, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (other > 0) throw new ValidationError(`«${raffle.title}» ya tiene una transmisión programada. Edítala en lugar de crear otra.`);
}

/** Margen para anunciar algo que está por empezar */
const EVENT_GRACE_MS = 60 * 60 * 1000;
const EVENT_TRANSITIONS: Record<string, string[]> = { scheduled: ['live', 'canceled'], live: ['completed'] };

function revalidateLiveEvents() {
  revalidatePath('/administrador', 'layout');
  revalidatePath('/staff', 'layout');
  revalidatePath('/', 'layout');
}

export async function createLiveEvent(input: LiveEventInput): Promise<MutationResult> {
  const result = await guarded('live_events.manage', 'Error al crear el evento', async (actor) => {
    const data = liveEventData(input);
    if (data.start_at.getTime() < Date.now() - EVENT_GRACE_MS) throw new ValidationError('La fecha de inicio ya pasó.');
    await assertEventRaffle(data.raffle_id);
    const event = await prisma.live_events.create({ data: { ...data, status: 'scheduled' } });
    await audit(actor, 'live_event.create', 'live_event', event.id, { title: event.title });
  });
  revalidateLiveEvents();
  return result;
}

export async function updateLiveEvent(eventId: string, input: LiveEventInput): Promise<MutationResult> {
  const result = await guarded('live_events.manage', 'Error al actualizar el evento', async (actor) => {
    const data = liveEventData(input);
    const before = await prisma.live_events.findUniqueOrThrow({ where: { id: String(eventId) }, select: { status: true, start_at: true, raffle_id: true } });
    if (before.status === 'scheduled' && minuteOf(before.start_at) !== minuteOf(data.start_at) && data.start_at.getTime() < Date.now() - EVENT_GRACE_MS) throw new ValidationError('La fecha de inicio ya pasó.');
    if (['scheduled', 'live'].includes(before.status) && before.raffle_id !== data.raffle_id) await assertEventRaffle(data.raffle_id, eventId);
    // Un evento oculto no puede seguir en la barra de aviso
    await prisma.live_events.update({ where: { id: String(eventId) }, data: { ...data, ...(data.is_visible ? {} : { show_as_alert: false }) } });
    await audit(actor, 'live_event.update', 'live_event', eventId);
  });
  revalidateLiveEvents();
  return result;
}

export async function setLiveEventStatus(eventId: string, status: string): Promise<MutationResult> {
  const result = await guarded('live_events.manage', 'Error al cambiar el estado', async (actor) => {
    const from = Object.keys(EVENT_TRANSITIONS).filter((key) => EVENT_TRANSITIONS[key].includes(status));
    const finished = status === 'completed' || status === 'canceled';
    const changed = await prisma.live_events.updateMany({ where: { id: String(eventId), status: { in: from } }, data: { status, ...(finished ? { show_as_alert: false } : {}) } });
    if (changed.count === 0) throw new ValidationError('Este evento ya cambió de estado. Actualiza la página.');
    await audit(actor, 'live_event.status_change', 'live_event', eventId, { status });
  });
  revalidateLiveEvents();
  return result;
}

/** Cambia la visibilidad; al ocultar un evento también se desactiva su alerta */
export async function setLiveEventVisibility(eventId: string, isVisible: boolean): Promise<MutationResult> {
  const result = await guarded('live_events.manage', 'Error al cambiar la visibilidad', async (actor) => {
    await prisma.live_events.update({
      where: { id: String(eventId) },
      data: { is_visible: Boolean(isVisible), ...(isVisible ? {} : { show_as_alert: false }) },
    });
    await audit(actor, 'live_event.visibility', 'live_event', eventId, { is_visible: Boolean(isVisible) });
  });
  revalidateLiveEvents();
  return result;
}

/** Solo un evento puede mostrarse como alerta a la vez. `replaces`: el que la persona aceptó quitar. */
export async function setLiveEventAlert(eventId: string, showAsAlert: boolean, replaces?: string): Promise<MutationResult> {
  const result = await guarded('live_events.manage', 'Error al cambiar el estado de alerta', async (actor) => {
    if (showAsAlert) {
      const event = await prisma.live_events.findUniqueOrThrow({ where: { id: String(eventId) }, select: { is_visible: true, status: true } });
      if (!event.is_visible) throw new ValidationError('Haz visible el evento antes de mostrarlo como aviso.');
      if (event.status === 'completed' || event.status === 'canceled') throw new ValidationError('No se puede avisar de un evento finalizado o cancelado.');
      const current = await prisma.live_events.findFirst({ where: { show_as_alert: true, status: { in: ['scheduled', 'live'] }, id: { notIn: [String(eventId), ...(isUuid(replaces) ? [replaces!] : [])] } }, select: { title: true } });
      if (current) throw new ValidationError(`«${current.title}» ya está en la barra de aviso. Actualiza la página para elegir si lo reemplazas.`);
    }
    await prisma.$transaction([
      ...(showAsAlert ? [prisma.live_events.updateMany({ where: { id: { not: String(eventId) } }, data: { show_as_alert: false } })] : []),
      prisma.live_events.update({ where: { id: String(eventId) }, data: { show_as_alert: Boolean(showAsAlert) } }),
    ]);
    await audit(actor, 'live_event.alert', 'live_event', eventId, { show_as_alert: Boolean(showAsAlert) });
  });
  revalidateLiveEvents();
  return result;
}

export async function deleteLiveEvent(eventId: string): Promise<MutationResult> {
  const result = await guarded('live_events.manage', 'Error al eliminar el evento', async (actor) => {
    await prisma.live_events.delete({ where: { id: String(eventId) } });
    await audit(actor, 'live_event.delete', 'live_event', eventId);
  });
  revalidateLiveEvents();
  return result;
}

// ---------------------------------------------------------------------------
// Métodos de pago
// ---------------------------------------------------------------------------

const PAYMENT_METHOD_TYPES: PaymentMethodType[] = ['manual_transfer', 'qr_code'];

export type PaymentMethodInput = {
  name: string;
  description: string | null;
  icon: string | null;
  type: PaymentMethodType;
  is_active: boolean;
  instructions: string | null;
  config: PaymentMethodConfig;
};

/** Solo se guardan los campos conocidos de la configuración (nada arbitrario desde el cliente) */
function sanitizePaymentConfig(type: PaymentMethodType, config: PaymentMethodConfig | null | undefined): PaymentMethodConfig {
  const scopes = (Array.isArray(config?.scopes) ? config.scopes : []).filter((scope) => scope === 'raffles' || scope === 'plans');
  const text = (value: unknown, max = 200) => optionalText(value, max, 'Un campo del método de pago') ?? undefined;
  const base: PaymentMethodConfig = { scopes: Array.from(new Set(scopes)), currency: 'USD' };

  if (type === 'manual_transfer') {
    const manual = config?.manual ?? {};
    return {
      ...base,
      manual: {
        bankName: text(manual.bankName),
        accountNumber: text(manual.accountNumber, 40),
        accountType: text(manual.accountType, 40),
        beneficiary: text(manual.beneficiary),
        identification: text(manual.identification, 20),
        instructions: text(manual.instructions, 1000),
        requiresProof: manual.requiresProof !== false,
      },
    };
  }

  const qr = config?.qr ?? {};
  const qrImageUrl = qr.qrImageUrl ? safeStoredFileUrl(qr.qrImageUrl, 'payment-qr-codes') : null;
  if (qr.qrImageUrl && !qrImageUrl) throw new ValidationError('La imagen del código QR no es válida');
  return {
    ...base,
    qr: {
      provider: text(qr.provider, 60),
      qrImageUrl: qrImageUrl ?? undefined,
      accountId: text(qr.accountId, 80),
      accountName: text(qr.accountName),
      instructions: text(qr.instructions, 1000),
      requiresProof: qr.requiresProof !== false,
    },
  };
}

/** Datos sin los que nadie podría pagar. Un método inactivo puede quedar a medias. */
function assertUsable(type: string, config: PaymentMethodConfig | null) {
  if (!config?.scopes?.length) throw new ValidationError('Elige si el método sirve para boletos, planes o ambos.');
  if (type === 'qr_code') {
    if (!config.qr?.qrImageUrl) throw new ValidationError('Sube la imagen del código QR o deja el método inactivo.');
    return;
  }
  const { bankName, accountNumber, beneficiary } = config.manual ?? {};
  if (!bankName || !beneficiary) throw new ValidationError('Faltan el banco o el beneficiario. Complétalos o deja el método inactivo.');
  const digits = String(accountNumber ?? '').replace(/[\s-]/g, '');
  if (!/^\d{6,20}$/.test(digits) || /^0+$/.test(digits)) throw new ValidationError('Escribe un número de cuenta real (de 6 a 20 dígitos) o deja el método inactivo.');
}

/** La misma cuenta dos veces confunde a quien paga y separa los comprobantes repetidos */
async function assertNewAccount(config: PaymentMethodConfig, exceptId?: string) {
  const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
  const number = digits(config.manual?.accountNumber);
  if (!number) return;
  const others = await prisma.payment_methods.findMany({ where: { is_active: true, type: 'manual_transfer', ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { name: true, config: true } });
  const same = others.find((other) => {
    const manual = (other.config as PaymentMethodConfig | null)?.manual;
    return digits(manual?.accountNumber) === number && String(manual?.bankName ?? '').trim().toLowerCase() === String(config.manual?.bankName ?? '').trim().toLowerCase();
  });
  if (same) throw new ValidationError(`Esa cuenta ya está activa en «${same.name}». Edita ese método en lugar de repetirla.`);
}

function paymentMethodData(input: PaymentMethodInput) {
  const name = optionalText(input.name, 80, 'El nombre');
  if (!name) throw new ValidationError('El nombre es requerido');
  if (!PAYMENT_METHOD_TYPES.includes(input.type)) throw new ValidationError('Tipo de método de pago no válido');

  return {
    name,
    description: optionalText(input.description, 300, 'La descripción'),
    // Los iconos ahora son de la biblioteca de la interfaz; se ignora el emoji antiguo
    icon: null,
    type: input.type,
    is_active: Boolean(input.is_active),
    instructions: optionalText(input.instructions, 1000, 'Las instrucciones'),
    config: sanitizePaymentConfig(input.type, input.config) as Prisma.InputJsonValue,
  };
}

function revalidatePaymentMethods() {
  revalidatePath('/administrador', 'layout');
  revalidatePath('/app', 'layout');
}

/** Cambiar dónde se cobra pide la contraseña otra vez */
export async function createPaymentMethod(input: PaymentMethodInput, password?: string) {
  const result = await guarded('payment_methods.manage', 'No se pudo guardar el método de pago.', async (actor) => {
    const data = paymentMethodData(input);
    if (data.is_active) {
      assertUsable(data.type, data.config as PaymentMethodConfig);
      await assertNewAccount(data.config as PaymentMethodConfig);
    }
    await confirmPassword(actor.id, password);
    const method = await prisma.payment_methods.create({ data });
    await audit(actor, 'payment_method.create', 'payment_method', method.id, { name: method.name });
    return toPlain(method);
  });
  revalidatePaymentMethods();
  return result;
}

export async function updatePaymentMethod(methodId: string, input: PaymentMethodInput, password?: string) {
  const result = await guarded('payment_methods.manage', 'No se pudo guardar el método de pago.', async (actor) => {
    const data = paymentMethodData(input);
    if (data.is_active) {
      assertUsable(data.type, data.config as PaymentMethodConfig);
      await assertNewAccount(data.config as PaymentMethodConfig, String(methodId));
    }
    await confirmPassword(actor.id, password);
    const method = await prisma.payment_methods.update({ where: { id: String(methodId) }, data });
    // Cambiar los datos de la cuenta bancaria es una operación sensible: se audita completa
    await audit(actor, 'payment_method.update', 'payment_method', methodId, { config: data.config as Record<string, unknown> });
    return toPlain(method);
  });
  revalidatePaymentMethods();
  return result;
}

export async function setPaymentMethodActive(methodId: string, isActive: boolean, password?: string): Promise<MutationResult> {
  const result = await guarded('payment_methods.manage', 'No se pudo actualizar el estado del método.', async (actor) => {
    if (isActive) {
      const method = await prisma.payment_methods.findUniqueOrThrow({ where: { id: String(methodId) } });
      assertUsable(method.type, method.config as PaymentMethodConfig | null);
      await assertNewAccount(method.config as PaymentMethodConfig, method.id);
    }
    await confirmPassword(actor.id, password);
    await prisma.payment_methods.update({ where: { id: String(methodId) }, data: { is_active: Boolean(isActive) } });
    await audit(actor, isActive ? 'payment_method.activate' : 'payment_method.deactivate', 'payment_method', methodId);
  });
  revalidatePaymentMethods();
  return result;
}

export async function deletePaymentMethod(methodId: string, password?: string): Promise<MutationResult> {
  const result = await guarded('payment_methods.manage', 'No se pudo eliminar el método.', async (actor) => {
    const transactions = await prisma.payment_transactions.count({ where: { payment_method_id: String(methodId) } });
    if (transactions > 0) {
      throw new ValidationError('Este método tiene pagos registrados. Desactívalo en lugar de eliminarlo.');
    }
    await confirmPassword(actor.id, password);
    await prisma.payment_methods.delete({ where: { id: methodId } });
    await audit(actor, 'payment_method.delete', 'payment_method', methodId);
  });
  revalidatePaymentMethods();
  return result;
}
