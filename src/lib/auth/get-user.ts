import { redirect } from 'next/navigation';
import { auth } from '../../auth';
import { prisma } from '../db';
import { can, canAccessAdmin, canAccessStaff, canAccessDashboard, getRedirectPath, type Permission } from './roles';
import { SUSPENDED_PATH } from './suspension';

export type User = {
  id: string;
  email: string;
  role: string;
  fullName: string;
  idNumber: string;
  phoneNumber: string;
  cityId?: number;
  parishId?: number;
  address: string;
  mustChangePassword: boolean;
};

export class AuthorizationError extends Error {
  constructor(message = 'No tienes permiso para realizar esta acción.') {
    super(message);
    this.name = 'AuthorizationError';
  }
}

export type AccountHolder = User & { suspension: { code: string } | null };

/**
 * Dueño de la sesión aunque su cuenta esté suspendida. Solo para lo que una suspensión no quita:
 * ver su situación, responder a un premio, recibir una devolución. Todo lo demás usa `getCurrentUser`.
 * Se lee siempre desde la base de datos (no desde el token), para que un cambio surta efecto de inmediato.
 */
export async function getAccountHolder(): Promise<AccountHolder | null> {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) return null;

    const account = await prisma.users.findUnique({ where: { id: userId }, include: { profile: true } });
    // Sesión emitida antes de un cambio de contraseña, rol o suspensión: ya no es válida
    if (!account?.profile || (session.user.sessionVersion ?? 0) !== account.session_version) return null;

    const profile = account.profile;
    return {
      id: account.id,
      email: account.email,
      role: profile.role,
      fullName: profile.full_name,
      idNumber: profile.id_number,
      phoneNumber: profile.phone_number,
      cityId: profile.city_id ?? undefined,
      parishId: profile.parish_id ?? undefined,
      address: profile.address,
      mustChangePassword: account.must_change_password,
      suspension: account.suspended_at ? { code: account.suspension_code ?? 'review' } : null,
    };
  } catch (error) {
    console.error('Error in getAccountHolder:', error);
    return null;
  }
}

/** Usuario autenticado con la cuenta activa: una cuenta suspendida cuenta como sin sesión */
export async function getCurrentUser(): Promise<User | null> {
  const holder = await getAccountHolder();
  if (!holder || holder.suspension) return null;
  const { suspension: _, ...user } = holder;
  return user;
}

/** Para páginas: sin sesión va al ingreso; con la cuenta suspendida, a la página que lo explica */
async function pageUser(currentPath?: string): Promise<User> {
  const holder = await getAccountHolder();
  if (!holder) redirect(currentPath ? `/iniciar-sesion?redirectTo=${encodeURIComponent(currentPath)}` : '/iniciar-sesion');
  if (holder.suspension) redirect(SUSPENDED_PATH);
  return holder;
}

export async function requireAuth(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) {
    throw new AuthorizationError('Tu sesión expiró. Inicia sesión nuevamente.');
  }
  return user;
}

export async function requireRole(role: 'admin' | 'staff' | 'participant'): Promise<User> {
  const user = await requireAuth();

  const roleChecks = {
    admin: canAccessAdmin,
    staff: canAccessStaff,
    participant: canAccessDashboard,
  };

  if (!roleChecks[role](user.role)) {
    throw new AuthorizationError(`Acceso denegado. Se requiere rol: ${role}`);
  }

  return user;
}

/** Verifica un permiso de la matriz en `roles.ts` (para acciones de servidor) */
export async function requirePermission(permission: Permission): Promise<User> {
  const user = await requireAuth();
  if (!can(user.role, permission)) {
    throw new AuthorizationError();
  }
  return user;
}

/**
 * Igual que `requirePermission`, pero para páginas: redirige en lugar de lanzar un error
 * (sin sesión → login; sin permiso → el panel que le corresponde a su rol).
 */
export async function requirePagePermission(permission: Permission, currentPath?: string): Promise<User> {
  const user = await pageUser(currentPath);
  if (!can(user.role, permission)) {
    redirect(getRedirectPath(user.role));
  }
  return user;
}

/** Usuario autenticado para páginas del área de participante */
export async function requirePageUser(currentPath?: string): Promise<User> {
  return pageUser(currentPath);
}
