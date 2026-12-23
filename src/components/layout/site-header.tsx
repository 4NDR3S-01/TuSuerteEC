'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Menu, X } from 'lucide-react';
import { ThemeToggle } from '../theme/theme-toggle';
import { Logo } from '../ui/logo';
import { useAuthContext } from '../auth/auth-provider';
import { getRedirectPath } from '../../lib/auth/roles';
import { PUBLIC_NAV_ITEMS } from '../../config/navigation';
import { cn } from '../../lib/utils';

const CTA = 'site-cta inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-bold';

type NavItem = { href: string; label: string };

type SiteHeaderProps = {
  navItems?: ReadonlyArray<NavItem>;
  /** @deprecated El botón de la cabecera se decide según la sesión */
  cta?: unknown;
};

export function SiteHeader({ navItems = PUBLIC_NAV_ITEMS }: Readonly<SiteHeaderProps>) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const { user, loading } = useAuthContext();

  // Cerrar el menú al navegar y bloquear el scroll mientras está abierto
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const isActive = (href: string) => !href.includes('#') && (href === '/' ? pathname === '/' : pathname?.startsWith(href));

  const accountActions = loading ? (
    <span className="h-10 w-28" aria-hidden />
  ) : user ? (
    <Link href={getRedirectPath(user.role)} className={CTA}>
      <LayoutDashboard className="size-4" aria-hidden />
      Mi cuenta
    </Link>
  ) : (
    <>
      <Link href="/iniciar-sesion" className="inline-flex min-h-11 items-center justify-center px-3 text-sm font-semibold underline-offset-8 hover:underline">Iniciar sesión</Link>
      <Link href="/registro" className={CTA}>Crear cuenta</Link>
    </>
  );

  return (
    <header className="site-header sticky top-0 z-40">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-8">
        <Logo mono />

        <nav aria-label="Principal" className="hidden items-center gap-1 lg:flex">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? 'page' : undefined}
              className={cn(
                'flex min-h-11 items-center px-3 text-sm font-semibold underline-offset-8 hover:underline',
                isActive(item.href) && 'underline decoration-2',
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <ThemeToggle />
          {accountActions}
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="menu-movil"
            aria-label={open ? 'Cerrar menú' : 'Abrir menú'}
            className="flex size-11 items-center justify-center rounded-full border-2 border-current"
          >
            {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
      </div>

      {open && (
        <div id="menu-movil" className="max-h-[calc(100svh-4rem)] overflow-y-auto lg:hidden">
          <nav aria-label="Principal (móvil)" className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-4">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="flex min-h-12 items-center text-2xl font-extrabold"
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-3 grid gap-2 border-t-2 border-current pt-4 [&>a]:w-full">{accountActions}</div>
          </nav>
        </div>
      )}
    </header>
  );
}
