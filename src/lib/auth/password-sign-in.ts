import { signIn } from 'next-auth/react';

/**
 * Ingreso con correo y contraseña sin salir de la página. Devuelve null si el servidor no responde: en ese caso `signIn`
 * manda a una página de error del navegador aunque se pida `redirect: false`, por eso se comprueba antes.
 */
export async function passwordSignIn(email: string, password: string) {
  try {
    const { ok } = await fetch('/api/auth/providers');
    return ok ? ((await signIn('credentials', { email, password, redirect: false })) ?? null) : null;
  } catch {
    return null;
  }
}
