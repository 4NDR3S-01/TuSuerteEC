'use client';

import { useState, type InputHTMLAttributes } from 'react';
import { ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react';
import { Input } from '../ui/kit';

/** Botón principal con forma de boleto: el talón lleva la flecha y se separa al pasar el ratón */
export function TicketSubmit({ label, busyLabel, busy, ready = true }: { label: string; busyLabel: string; busy: boolean; ready?: boolean }) {
  return (
    <button type="submit" className="auth-submit" disabled={busy || !ready} data-busy={busy || undefined}>
      <span className="auth-submit-body">{busy ? busyLabel : label}</span>
      <span className="auth-submit-stub">{busy ? <Loader2 className="animate-spin" aria-hidden /> : <ArrowRight aria-hidden />}</span>
    </button>
  );
}

type PasswordInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /** Para que dos campos se muestren a la vez con un solo botón */
  shown?: boolean;
  onShownChange?: (shown: boolean) => void;
};

/** Contraseña con el botón para verla */
export function PasswordInput({ shown, onShownChange, ...props }: PasswordInputProps) {
  const [ownShown, setOwnShown] = useState(false);
  const visible = shown ?? ownShown;
  return (
    <div className="relative">
      <Input {...props} type={visible ? 'text' : 'password'} className="pr-14" />
      <button type="button" className="auth-eye" onClick={() => (onShownChange ?? setOwnShown)(!visible)} aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
        {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      </button>
    </div>
  );
}
