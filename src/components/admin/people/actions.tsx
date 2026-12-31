'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { deleteUser, excludeFromRaffle, reactivateUser, suspendUser, updateUserRole } from '../../../lib/actions/admin';
import { SUSPENSION_REASONS, type SuspensionCode } from '../../../lib/auth/suspension';
import { ROLE_LABELS } from '../../../lib/raffle/labels';
import { ConfirmPassword } from '../confirm-password';
import { useToast } from '../../../hooks/use-toast';
import { Dialog } from '../../ui/dialog';
import { Button, Field, inputStyles } from '../../ui/kit';

type Action = 'role' | 'exclude' | 'suspend' | 'reactivate' | 'delete';
type Props = { person: { id: string; full_name: string; role: string; suspended: boolean; history: number };
  /** Sorteos sin cerrar en los que participa */
  raffles: Array<{ id: string; title: string }>;
};

const TEXT: Record<Action, { title: string; body: string; cta: string; done: string }> = {
  role: { title: 'Cambiar rol', body: 'Staff revisa pagos, ganadores y transmisiones. Administrador tiene acceso a todo. El equipo no puede comprar boletos ni planes. La persona tendrá que iniciar sesión de nuevo.', cta: 'Cambiar rol', done: 'Rol actualizado.' },
  exclude: { title: 'Excluir de un sorteo', body: 'Sus boletos dejan de participar en ese sorteo y no cuentan para la meta. No podrá comprar más boletos en él. No se puede deshacer. Su cuenta sigue activa.', cta: 'Excluir', done: 'Persona excluida del sorteo.' },
  suspend: { title: 'Suspender cuenta', body: 'No podrá comprar ni usar su panel. Al ingresar verá el motivo que elijas. Conserva sus boletos, sigue participando con ellos y puede aceptar un premio o recibir una devolución. Le avisaremos por correo.', cta: 'Suspender', done: 'Cuenta suspendida.' },
  reactivate: { title: 'Reactivar cuenta', body: 'Podrá comprar y usar su panel otra vez. Le avisaremos por correo.', cta: 'Reactivar', done: 'Cuenta reactivada.' },
  delete: { title: 'Eliminar cuenta', body: 'La cuenta no tiene pagos, boletos ni premios. No se puede deshacer.', cta: 'Eliminar', done: 'Cuenta eliminada.' },
};

export function PersonActions({ person, raffles }: Props) {
  const router = useRouter();
  const { showToast } = useToast();
  const [action, setAction] = useState<Action | null>(null);
  const [role, setRole] = useState(person.role);
  const [code, setCode] = useState<SuspensionCode>('review');
  const [detail, setDetail] = useState('');
  const [raffleId, setRaffleId] = useState('');
  const [refund, setRefund] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = (next: Action) => {
    setRole(person.role);
    setCode('review');
    setDetail('');
    setRaffleId(raffles.length === 1 ? raffles[0].id : '');
    setRefund(null);
    setPassword('');
    setError(null);
    setAction(next);
  };

  const submit = async () => {
    if (!action) return;
    setBusy(true);
    setError(null);
    const run = {
      role: () => updateUserRole(person.id, role, password),
      suspend: () => suspendUser(person.id, code, detail || null),
      exclude: async () => {
        const { error } = await excludeFromRaffle(person.id, raffleId, detail, refund!);
        return { success: !error, error: error ?? undefined };
      },
      reactivate: () => reactivateUser(person.id),
      delete: () => deleteUser(person.id),
    }[action];
    const result = await run().catch(() => ({ success: false, error: 'No hay conexión. Vuelve a intentarlo.' }));
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No se pudo completar.');
    showToast({ type: 'success', description: TEXT[action].done });
    setAction(null);
    if (action === 'delete') router.push('/administrador/personas');
    else router.refresh();
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" onClick={() => open('role')}>Cambiar rol</Button>
      {raffles.length > 0 && <Button variant="secondary" onClick={() => open('exclude')}>Excluir de un sorteo</Button>}
      {person.suspended ? <Button variant="secondary" onClick={() => open('reactivate')}>Reactivar</Button> : <Button variant="secondary" onClick={() => open('suspend')}>Suspender</Button>}
      {person.history === 0 && <Button variant="ghost" className="text-[color:var(--danger)]" onClick={() => open('delete')}>Eliminar</Button>}
      {action && (
        <Dialog title={TEXT[action].title} cta={TEXT[action].cta} danger={action === 'exclude' || action === 'suspend' || action === 'delete'} busy={busy} error={error} onClose={() => setAction(null)} onSubmit={submit}>
          <p className="font-semibold">{person.full_name}</p>
          <p className="text-sm text-[color:var(--muted-foreground)]">{TEXT[action].body}</p>
          {action === 'role' && (
            <Field label="Nuevo rol" htmlFor="person-role">
              <select id="person-role" value={role} onChange={(event) => setRole(event.target.value)} className={inputStyles}>
                {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
          )}
          {action === 'role' && role === 'admin' && person.role !== 'admin' && <ConfirmPassword id="person-password" value={password} onChange={setPassword} />}
          {action === 'exclude' && (
            <>
              <Field label="Sorteo" htmlFor="person-raffle" required>
                <select id="person-raffle" value={raffleId} onChange={(event) => setRaffleId(event.target.value)} className={inputStyles}>
                  <option value="">Elige un sorteo</option>
                  {raffles.map((raffle) => <option key={raffle.id} value={raffle.id}>{raffle.title}</option>)}
                </select>
              </Field>
              <Field label="Motivo" htmlFor="person-exclude-reason" hint="La persona lo verá." required>
                <textarea id="person-exclude-reason" value={detail} onChange={(event) => setDetail(event.target.value)} maxLength={300} rows={3} className={inputStyles} />
              </Field>
              <fieldset className="space-y-2 text-sm">
                <legend className="mb-2 font-semibold">¿Hay que devolverle el dinero?</legend>
                <label className="flex min-h-11 items-center gap-3"><input type="radio" name="person-refund" checked={refund === true} onChange={() => setRefund(true)} /> Sí, su dinero llegó: crear la devolución</label>
                <label className="flex min-h-11 items-center gap-3"><input type="radio" name="person-refund" checked={refund === false} onChange={() => setRefund(false)} /> No, el dinero nunca llegó o no corresponde</label>
              </fieldset>
            </>
          )}
          {action === 'suspend' && (
            <>
              <Field label="Motivo" htmlFor="person-reason" hint={`La persona verá: «${SUSPENSION_REASONS[code].message}»`} required>
                <select id="person-reason" value={code} onChange={(event) => setCode(event.target.value as SuspensionCode)} className={inputStyles}>
                  {Object.entries(SUSPENSION_REASONS).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}
                </select>
              </Field>
              <Field label="Nota interna (opcional)" htmlFor="person-detail" hint="Queda en el registro. La persona no la ve.">
                <textarea id="person-detail" value={detail} onChange={(event) => setDetail(event.target.value)} maxLength={300} rows={3} className={inputStyles} />
              </Field>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
