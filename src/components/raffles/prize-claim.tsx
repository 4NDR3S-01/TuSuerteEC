'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, Trophy } from 'lucide-react';
import { acceptMyPrize, declineMyPrize } from '../../lib/actions/prizes';
import { formatDateTime } from '../../lib/raffle/labels';
import { useToast } from '../../hooks/use-toast';
import { Button, Card } from '../ui/kit';

type Props = {
  prize: { id: string; status: string; position: number | null; deadline: string | null; left: string | null; raffleTitle: string; description: string };
  contact: { phone: string | null; email: string };
  /** Con la cuenta suspendida no puede cambiar sus datos */
  canEditContact?: boolean;
};

/** Premio ganado: aceptar, renunciar o ver que ya está aceptado */
export function PrizeClaim({ prize, contact, canEditContact = true }: Props) {
  const router = useRouter();
  const { showToast } = useToast();
  const [declining, setDeclining] = useState(false);
  const [busy, setBusy] = useState(false);
  const accepted = prize.status === 'accepted';

  const submit = async (action: typeof acceptMyPrize, success: string) => {
    setBusy(true);
    const result = await action(prize.id).catch(() => ({ success: false, error: 'No hay conexión. Vuelve a intentarlo.' }));
    setBusy(false);
    showToast(result.success ? { type: 'success', description: success } : { type: 'error', description: result.error ?? 'No se pudo guardar.' });
    router.refresh();
  };

  return (
    <Card className="space-y-4 border-[color:var(--success)]/40 bg-[color:var(--success-soft)] p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <Trophy className="mt-1 size-6 shrink-0 text-[color:var(--success)]" aria-hidden />
        <div className="space-y-1">
          <h2 className="text-lg font-bold">{accepted ? 'Premio aceptado' : `¡Ganaste el ${prize.position}° lugar!`}</h2>
          <p className="font-semibold">{prize.description}</p>
          <p className="text-sm">Sorteo: {prize.raffleTitle}</p>
        </div>
      </div>
      <p className="text-sm">
        {accepted ? 'Te contactaremos para coordinar la entrega al ' : 'Al aceptar, te contactaremos para coordinar la entrega al '}
        <strong>{contact.phone ?? 'teléfono de tu cuenta'}</strong> o a <strong className="break-all">{contact.email}</strong>.{canEditContact && <> <Link href="/app/cuenta" className="font-semibold underline">Actualizar mis datos</Link></>}
      </p>
      {!accepted && (
        <>
          {prize.deadline && <p className="text-sm font-semibold">{prize.left && `${prize.left}. `}Acepta antes del {formatDateTime(prize.deadline)}. Si no respondes, el premio pasa a un suplente.</p>}
          {declining ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="w-full text-sm">Si renuncias, no podrás recuperar este premio, ni siquiera con otro de tus boletos.</p>
              <Button variant="secondary" onClick={() => setDeclining(false)} disabled={busy}>Volver</Button>
              <Button variant="danger" onClick={() => void submit(declineMyPrize, 'Registramos tu renuncia.')} disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden />} Sí, renuncio al premio
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void submit(acceptMyPrize, 'Premio aceptado. Te contactaremos pronto.')} disabled={busy}>
                {busy && <Loader2 className="animate-spin" aria-hidden />} Aceptar mi premio
              </Button>
              <Button variant="ghost" onClick={() => setDeclining(true)} disabled={busy}>No lo quiero</Button>
            </div>
          )}
        </>
      )}
      <p className="text-xs">Nunca te pediremos dinero para entregar un premio.</p>
    </Card>
  );
}
