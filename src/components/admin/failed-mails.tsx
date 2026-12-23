'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { dismissMail, retryAllMails, retryMail } from '../../lib/actions/settings';
import type { FailedMail } from '../../lib/mail-outbox';
import type { Page } from '../../lib/queries/page';
import { formatDateTime } from '../../lib/format';
import { useToast } from '../../hooks/use-toast';
import { Pager } from '../ops/pager';
import { Button } from '../ui/kit';

export function FailedMails({ data }: { data: Page<FailedMail> }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<{ success: boolean; error?: string }>, done: string) => {
    setBusy(true);
    const result = await action().catch(() => ({ success: false, error: 'No hay conexión. Vuelve a intentarlo.' }));
    setBusy(false);
    showToast(result.success ? { type: 'success', description: done } : { type: 'error', description: result.error ?? 'No se pudo completar.' });
    router.refresh();
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Correos que no se pudieron enviar</h2>
        <Button variant="secondary" disabled={busy} onClick={() => void run(retryAllMails, 'Los correos volvieron a la cola.')}>Reintentar todos</Button>
      </div>
      <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
        {data.rows.map((mail) => (
          <li key={mail.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="font-semibold">{mail.subject}</p>
              <p className="text-[color:var(--muted-foreground)]">{mail.to} · {formatDateTime(mail.at)}</p>
              {mail.error && <p className="text-xs text-[color:var(--danger)]">{mail.error}</p>}
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => void run(() => retryMail(mail.id), 'El correo volvió a la cola.')}>Reintentar</Button>
              <Button variant="ghost" disabled={busy} onClick={() => void run(() => dismissMail(mail.id), 'Correo descartado.')}>Descartar</Button>
            </div>
          </li>
        ))}
      </ul>
      <Pager page={data.page} pages={data.pages} total={data.total} params={{}} noun={['correo', 'correos']} />
    </section>
  );
}
