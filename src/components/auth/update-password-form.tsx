'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { resetPasswordWithToken, verifyPasswordResetToken } from '../../lib/actions/auth';
import { Field, Notice } from '../ui/kit';
import { PasswordInput, TicketSubmit } from './auth-controls';

type Errors = { password?: string; confirm?: string; form?: string };

export function UpdatePasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';

  /** Si el enlace de recuperación todavía sirve */
  const [link, setLink] = useState<'checking' | 'valid' | 'invalid'>('checking');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  useEffect(() => {
    let isMounted = true;
    verifyPasswordResetToken(token)
      .catch((error) => {
        console.error('[UPDATE PASSWORD] Error verificando enlace:', error);
        return false;
      })
      .then((valid) => {
        if (isMounted) setLink(valid ? 'valid' : 'invalid');
      });
    return () => {
      isMounted = false;
    };
  }, [token]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setErrors({ confirm: 'Las contraseñas no coinciden.' });
      document.getElementById('confirm-password')?.focus();
      return;
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setErrors({ password: 'La contraseña debe tener al menos 8 caracteres, con letras y números.' });
      document.getElementById('new-password')?.focus();
      return;
    }

    setErrors({});
    setSubmitting(true);
    const failed = 'No pudimos actualizar tu contraseña. Intenta nuevamente.';
    const result = await resetPasswordWithToken(token, password).catch(() => ({ success: false, error: failed }));
    if (!result.success) {
      setErrors({ form: result.error ?? failed });
      setSubmitting(false);
      return;
    }
    router.replace('/iniciar-sesion?reason=password_reset');
  };

  if (link === 'checking') {
    return (
      <p className="flex items-center gap-3 py-8 text-lg" role="status">
        <Loader2 className="size-6 animate-spin" aria-hidden />
        Verificando enlace de recuperación...
      </p>
    );
  }

  if (link === 'invalid') {
    return (
      <>
        <Notice tone="warning" title={token ? 'El enlace expiró o ya fue usado' : 'Enlace no válido'}>
          {token ? 'El enlace de recuperación expiró o ya fue usado. Solicita uno nuevo.' : 'Para cambiar tu contraseña usa el enlace de recuperación que generaste desde "Recuperar contraseña".'}
        </Notice>
        <div className="auth-links">
          <Link href="/recuperar" replace>Solicitar nuevo enlace</Link>
          <Link href="/iniciar-sesion" replace>Ir a iniciar sesión</Link>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={handleSubmit} method="post" noValidate className="auth-fields">
      {errors.form && <Notice tone="danger">{errors.form}</Notice>}
      <Field label="Nueva contraseña" htmlFor="new-password" error={errors.password} hint="Mínimo 8 caracteres, letras y números" required>
        <PasswordInput
          id="new-password"
          name="new-password"
          autoComplete="new-password"
          required
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={errors.password ? 'new-password-error' : undefined}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      <Field label="Confirmar contraseña" htmlFor="confirm-password" error={errors.confirm} required>
        <PasswordInput
          id="confirm-password"
          name="confirm-password"
          autoComplete="new-password"
          required
          aria-invalid={errors.confirm ? true : undefined}
          aria-describedby={errors.confirm ? 'confirm-password-error' : undefined}
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
      </Field>
      <TicketSubmit label="Actualizar contraseña" busyLabel="Actualizando..." busy={submitting} />
    </form>
  );
}
