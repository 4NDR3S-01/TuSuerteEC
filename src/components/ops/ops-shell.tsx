'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle, Bell, KeyRound, LogOut, X, type LucideIcon } from 'lucide-react';
import { Logo } from '../ui/logo';
import { ThemeToggle } from '../theme/theme-toggle';
import { useAuthContext } from '../auth/auth-provider';
import { getInbox, type InboxSummary } from '../../lib/actions/ops';
import { BottomNav, NavCount } from './bottom-nav';
import { MenuDialog } from './menu-dialog';
import { cn } from '../../lib/utils';

/** `section` es el prefijo que mantiene marcada la opción dentro de su sección; `short` se usa en la barra inferior */
export type OpsNavItem = { href: string; label: string; short?: string; icon: LucideIcon; exact?: boolean; section?: string; /** Pendientes que suma su contador */ counts?: Array<keyof InboxSummary['counts']> };

const BELL_ITEMS = 6;

type Props = {
  basePath: '/administrador' | '/staff' | '/app';
  title: string;
  nav: OpsNavItem[];
  /** Contadores propios del panel, por dirección */
  counters?: Record<string, number>;
  /** Las cuatro opciones de la barra inferior en celular */
  mainHrefs: string[];
  children: ReactNode;
  /** La cuenta usa una contraseña temporal asignada por un administrador */
  mustChangePassword?: boolean;
  /** Reemplaza la campana de tareas operativas (p. ej., notificaciones del participante) */
  headerActions?: ReactNode;
  /** Contenido extra al pie de la barra lateral */
  sidebarFooter?: ReactNode;
  /** Ruta de "Mi cuenta" para el aviso de contraseña temporal */
  accountHref?: string;
};

/** Estructura común de los paneles de operación (staff) y administración */
export function OpsShell({ basePath, title, nav, counters, mainHrefs, children, mustChangePassword = false, headerActions, sidebarFooter, accountHref }: Props) {
  const pathname = usePathname();
  const { user, signOut, isProcessing } = useAuthContext();
  const [menuOpen, setMenuOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [inbox, setInbox] = useState<InboxSummary>({ items: [], total: 0, workerDown: false, counts: { payments: 0, winners: 0, refunds: 0 } });

  useEffect(() => {
    setMenuOpen(false);
    setAlertsOpen(false);
  }, [pathname]);

  // Pendientes reales; se refrescan al navegar y cada minuto
  useEffect(() => {
    if (basePath === '/app') return;
    const load = () => getInbox().then(setInbox).catch(() => undefined);
    load();
    const interval = setInterval(load, 60_000);
    return () => clearInterval(interval);
  }, [basePath, pathname]);

  const isActive = (item: OpsNavItem) =>
    item.exact ? pathname === item.href : pathname === item.href || Boolean(pathname?.startsWith(`${item.section ?? item.href}/`));

  const countOf = (item: OpsNavItem) => counters?.[item.href] ?? (item.counts ?? []).reduce((sum, key) => sum + inbox.counts[key], 0);
  const mainItems = mainHrefs.map((href) => nav.find((item) => item.href === href)!);

  const sidebar = (
    <nav aria-label={title} data-theme="dark" className="panel-side flex h-full flex-col gap-5 p-4 text-[color:var(--foreground)]">
      <div className="flex items-center justify-between px-2">
        <Logo href={basePath} size="sm" />
        <button type="button" className="flex size-11 items-center justify-center rounded-lg lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Cerrar menú">
          <X className="size-5" aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {nav.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMenuOpen(false)}
            aria-current={isActive(item) ? 'page' : undefined}
            className={cn(
              'flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors',
              isActive(item)
                ? 'bg-[#223263] font-bold text-white'
                : 'text-[#dfe6f7] hover:bg-white/10 hover:text-white',
            )}
          >
            <item.icon className="size-[18px] shrink-0" aria-hidden />
            <span className="flex-1">{item.label}</span>
            <NavCount value={countOf(item)} />
          </Link>
        ))}
      </div>
      <div className="space-y-2 border-t border-white/15 pt-4">
        {sidebarFooter}
        {user && (
          <div className="px-3">
            <p className="truncate text-sm font-semibold">{user.fullName}</p>
            <p className="truncate text-xs text-[#b9c5e3]">{user.email}</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={isProcessing}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-[#dfe6f7] hover:bg-white/10 hover:text-white"
        >
          <LogOut className="size-4" aria-hidden /> Cerrar sesión
        </button>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[color:var(--background)] text-[color:var(--foreground)]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 bg-[color:var(--brand)] lg:block">{sidebar}</aside>
      {menuOpen && <MenuDialog onClose={() => setMenuOpen(false)}>{sidebar}</MenuDialog>}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 border-t-4 border-t-[#f2c13f] items-center justify-between gap-3 border-b border-[color:var(--border)] bg-[color:var(--background)]/90 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 lg:hidden">
            <Logo href={basePath} size="sm" />
          </div>
          <p className="hidden text-sm text-[color:var(--muted-foreground)] lg:block">{title}</p>
          <div className="flex items-center gap-2">
            <Link href="/" className="hidden rounded-lg px-3 py-2 text-sm font-medium text-[color:var(--muted-foreground)] hover:bg-[color:var(--muted)] sm:block">
              Ver sitio público
            </Link>
            <ThemeToggle />
            {headerActions ?? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setAlertsOpen((value) => !value)}
                aria-expanded={alertsOpen}
                aria-label={`Pendientes: ${inbox.total}`}
                className="relative flex size-11 items-center justify-center rounded-full border border-[color:var(--border)] bg-[color:var(--muted)]"
              >
                <Bell className="size-5" aria-hidden />
                {inbox.total > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full bg-[color:var(--danger)] text-[10px] font-bold text-white">
                    {inbox.total > 99 ? '99+' : inbox.total}
                  </span>
                )}
              </button>
              {alertsOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-2 shadow-[var(--shadow-raised)]">
                  {inbox.total === 0 ? (
                    <p className="p-4 text-sm text-[color:var(--muted-foreground)]">Todo al día.</p>
                  ) : (
                    <>
                      {inbox.items.slice(0, BELL_ITEMS).map((item) => (
                        <Link key={item.id} href={item.href} onClick={() => setAlertsOpen(false)} className="block rounded-xl p-3 hover:bg-[color:var(--muted)]">
                          <p className="text-sm font-semibold [overflow-wrap:anywhere]">{item.level === 'urgent' && <span className="text-[color:var(--danger)]">Urgente · </span>}{item.title}</p>
                          <p className="text-xs text-[color:var(--muted-foreground)]">{item.detail}</p>
                        </Link>
                      ))}
                      <Link href={basePath} onClick={() => setAlertsOpen(false)} className="flex min-h-11 items-center justify-center border-t border-[color:var(--border)] text-sm font-semibold">Ver todos los pendientes</Link>
                    </>
                  )}
                </div>
              )}
            </div>
            )}
          </div>
        </header>
        <main id="contenido" className="flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:py-8">
          {inbox.workerDown && pathname !== basePath && (
            <div role="alert" className="mx-auto mb-6 flex max-w-7xl items-start gap-3 rounded-2xl border border-[color:var(--danger)]/30 bg-[color:var(--danger-soft)] p-4 text-sm">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-[color:var(--danger)]" aria-hidden />
              <span>
                <span className="block font-semibold">El proceso automático está detenido</span>
                Mientras tanto, los sorteos no se cierran ni se realizan solos. Mira el detalle en «Hoy».
              </span>
            </div>
          )}
          {mustChangePassword && pathname !== (accountHref ?? `${basePath}/cuenta`).split('?')[0] && (
            <div role="alert" className="mx-auto mb-6 flex max-w-7xl flex-col gap-3 rounded-2xl border border-[color:var(--warning)]/30 bg-[color:var(--warning-soft)] p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-center gap-2 font-medium">
                <KeyRound className="size-5 shrink-0 text-[color:var(--warning)]" aria-hidden />
                Estás usando una contraseña temporal. Cámbiala ahora para proteger tu cuenta.
              </span>
              <Link href={accountHref ?? `${basePath}/cuenta`} className="shrink-0 rounded-xl bg-[color:var(--accent)] px-4 py-2 text-center font-semibold text-[color:var(--accent-foreground)]">
                Cambiar contraseña
              </Link>
            </div>
          )}
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
      <BottomNav label="Secciones principales" items={mainItems} countOf={countOf} isActive={isActive} menuOpen={menuOpen} onMore={() => setMenuOpen(true)} />
    </div>
  );
}
