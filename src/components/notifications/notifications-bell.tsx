'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell } from 'lucide-react';
import { getMyUnreadNotificationsCount } from '../../lib/actions/notifications';

/** Cambia al leer avisos: la página lo pide sin esperar al próximo minuto */
export const NOTICES_READ = 'tusuerte:avisos-leidos';

/** Avisos sin leer; se actualiza al navegar, al leerlos y cada minuto */
export function useUnreadNotices(): number {
  const pathname = usePathname();
  const [count, setCount] = useState(0);
  useEffect(() => {
    const load = () => getMyUnreadNotificationsCount().then(setCount).catch(() => undefined);
    load();
    const interval = setInterval(load, 60_000);
    window.addEventListener(NOTICES_READ, load);
    return () => {
      clearInterval(interval);
      window.removeEventListener(NOTICES_READ, load);
    };
  }, [pathname]);
  return count;
}

export function NotificationsBell({ count }: { count: number }) {
  return (
    <Link
      href="/app/avisos"
      aria-label={count > 0 ? `Avisos: ${count} sin leer` : 'Avisos'}
      className="relative flex size-11 items-center justify-center rounded-full border border-[color:var(--border)] bg-[color:var(--muted)]"
    >
      <Bell className="size-5" aria-hidden />
      {count > 0 && (
        <span aria-hidden className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full bg-[color:var(--danger)] text-[10px] font-bold text-white dark:text-[#111827]">
          {count > 9 ? '9+' : count}
        </span>
      )}
    </Link>
  );
}
