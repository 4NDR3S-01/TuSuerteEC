'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { deleteNotification, markNotificationsAsRead } from '../../lib/actions/notifications';
import { formatDateTime, plural } from '../../lib/format';
import { useToast } from '../../hooks/use-toast';
import { Button, Card } from '../ui/kit';
import { NOTICES_READ } from './notifications-bell';

export type NoticeRow = { id: string; title: string; message: string; read: boolean; actionUrl: string | null; at: string };

const OFFLINE = 'No hay conexión. Vuelve a intentarlo.';

/** Avisos de la persona: primero los que no ha leído. Abrir uno lo marca como leído. */
export function NoticeList({ notices, unread }: { notices: NoticeRow[]; unread: number }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  const change = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      window.dispatchEvent(new Event(NOTICES_READ));
      if (done) showToast({ type: 'success', description: done });
      router.refresh();
    } catch {
      showToast({ type: 'error', description: OFFLINE });
    } finally {
      setBusy(false);
    }
  };

  const open = (notice: NoticeRow) => {
    // Se abre aunque no se pueda marcar: leerlo importa más que el contador
    if (!notice.read) void markNotificationsAsRead([notice.id]).then(() => window.dispatchEvent(new Event(NOTICES_READ))).catch(() => undefined);
    if (notice.actionUrl) router.push(notice.actionUrl);
  };

  const list = (rows: NoticeRow[]) => (
    <Card>
      <ul className="divide-y divide-[color:var(--border)] px-5">
        {rows.map((notice) => (
          <li key={notice.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <p className="font-semibold">{notice.title}</p>
              <p className="text-sm">{notice.message}</p>
              <p className="mt-1 text-sm text-[color:var(--muted-foreground)]">{formatDateTime(notice.at)}</p>
            </div>
            <div className="flex shrink-0 gap-1">
              {notice.actionUrl && <Button variant="secondary" onClick={() => open(notice)} aria-label={`Ver: ${notice.title}`}>Ver</Button>}
              {!notice.read && <Button variant="ghost" disabled={busy} onClick={() => change(() => markNotificationsAsRead([notice.id]))} aria-label={`Marcar como leído: ${notice.title}`}>Ya lo leí</Button>}
              {notice.read && <Button variant="ghost" size="icon" disabled={busy} onClick={() => change(() => deleteNotification(notice.id), 'Borraste el aviso.')} aria-label={`Borrar aviso: ${notice.title}`}><Trash2 aria-hidden /></Button>}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );

  const [fresh, old] = [notices.filter((notice) => !notice.read), notices.filter((notice) => notice.read)];
  return (
    <div className="space-y-8">
      {fresh.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Por leer</h2>
            <Button variant="ghost" disabled={busy} onClick={() => change(() => markNotificationsAsRead('all'), `Marcaste ${plural(unread, 'aviso como leído', 'avisos como leídos')}.`)}>Marcar todos como leídos</Button>
          </div>
          {list(fresh)}
        </section>
      )}
      {old.length > 0 && <section className="space-y-3"><h2 className="text-lg font-bold">Anteriores</h2>{list(old)}</section>}
    </div>
  );
}
