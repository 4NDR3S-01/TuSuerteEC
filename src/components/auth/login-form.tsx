'use client';

import type { ChangeEvent, FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '../../hooks/use-toast';
import { passwordSignIn } from '../../lib/auth/password-sign-in';
import { safeInternalPath } from '../../lib/auth/roles';
import { Field, Input, Notice } from '../ui/kit';
import { PasswordInput, TicketSubmit } from './auth-controls';

type FormState = {
  email: string;
  password: string;
};

type LoginFormProps = {
  redirectTo?: string;
};

export function LoginForm({ redirectTo }: LoginFormProps = {}) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>({ email: '', password: '' });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useToast();
  const safeRedirectTo = safeInternalPath(redirectTo);
  // Hasta hidratar, el envío nativo haría un GET y perdería los datos: el botón espera
  const [ready, setReady] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // El gestor de contraseñas puede llenar los campos antes de hidratar: sin esto, React los borraría
    const typed = new FormData(formRef.current);
    setForm({ email: String(typed.get('email') ?? ''), password: String(typed.get('password') ?? '') });
    setReady(true);
  }, []);

  const handleChange = (field: keyof FormState) => (event: ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [field]: event.target.value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsLoading(true);
    setError(null);

    const result = await passwordSignIn(form.email, form.password);

    if (!result) {
      setError('No pudimos conectar. Revisa tu internet y vuelve a intentarlo.');
      setIsLoading(false);
      return;
    }

    if (result.error) {
      setError(mapAuthError(result.code));
      setIsLoading(false);
      return;
    }

    showToast({
      type: 'success',
      description: 'Inicio de sesión exitoso. Redirigiendo…',
    });

    let destination = safeRedirectTo;

    if (!destination) {
      try {
        const response = await fetch('/api/auth/resolve-redirect', {
          method: 'GET',
          headers: {
            Accept: 'application/json',
          },
        });

        if (response.ok) {
          const data: { path?: string } = await response.json();
          destination = safeInternalPath(data.path) ?? destination;
        }
      } catch (resolveError) {
        console.error('Error resolving redirect path:', resolveError);
      }
    }

    router.push(destination ?? '/app');
    router.refresh();
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} method="post" className="auth-fields">
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Correo electrónico" htmlFor="email" required>
        <Input id="email" name="email" type="email" autoComplete="email" required value={form.email} onChange={handleChange('email')} />
      </Field>
      <Field label="Contraseña" htmlFor="password" required>
        <PasswordInput id="password" name="password" autoComplete="current-password" required value={form.password} onChange={handleChange('password')} />
      </Field>
      <TicketSubmit label="Ingresar" busyLabel="Ingresando…" busy={isLoading} ready={ready} />
    </form>
  );
}

function mapAuthError(code: string | undefined): string {
  if (code === 'invalid_credentials') {
    return 'Credenciales inválidas. Verifica tu correo y contraseña.';
  }

  if (code === 'missing_profile') {
    return 'Tu cuenta no tiene un perfil completo. Contacta a soporte.';
  }

  if (code === 'account_suspended') {
    return 'Tu cuenta está suspendida. Si crees que es un error, contáctanos.';
  }

  if (code === 'too_many_attempts') {
    return 'Demasiados intentos. Espera 15 minutos antes de volver a intentarlo.';
  }

  return 'No pudimos iniciar sesión. Intenta nuevamente en unos minutos.';
}
