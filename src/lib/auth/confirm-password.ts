import 'server-only';

import bcrypt from 'bcryptjs';
import { prisma } from '../db';
import { checkRateLimit } from '../security/rate-limit';

export class PasswordConfirmationError extends Error {}

/** Pide la contraseña otra vez: una sesión olvidada abierta no basta para dar administración ni cambiar dónde se cobra */
export async function confirmPassword(userId: string, password: unknown): Promise<void> {
  if (typeof password !== 'string' || !password) throw new PasswordConfirmationError('Escribe tu contraseña para confirmar.');
  if (!checkRateLimit(`confirm-password:${userId}`, { limit: 10, windowMs: 15 * 60_000 }).allowed) {
    throw new PasswordConfirmationError('Demasiados intentos. Espera unos minutos.');
  }
  const account = await prisma.users.findUnique({ where: { id: userId }, select: { password_hash: true } });
  if (!account || !(await bcrypt.compare(password, account.password_hash))) throw new PasswordConfirmationError('Esa no es tu contraseña.');
}
