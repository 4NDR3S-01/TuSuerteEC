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

const CTA = 'site-cta inline-flex shrink-0 whitespace-nowrap min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-bold';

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
    <span className="h-11 lg:w-60" aria-hidden />
  ) : user ? (
    <Link href={getRedirectPath(user.role)} className={CTA}>
      <LayoutDashboard className="size-4" aria-hidden />
      Mi cuenta
    </Link>
  ) : (
    <>
      <Link href="/iniciar-sesion" aria-current={isActive('/iniciar-sesion') ? 'page' : undefined} className="site-nav-link justify-center">Iniciar sesión</Link>
      <Link href="/registro" className={CTA}>Crear cuenta</Link>
    </>
  );

  return (
    <header className="site-header">
      {/* Al tocar fuera del menú del celular se cierra */}
      {open && <div className="fixed inset-0 bg-[#050a1f]/45 lg:hidden" onClick={() => setOpen(false)} aria-hidden />}
      <div className="site-bar">
        <div className="site-bar-ticket">
          <div className="site-bar-body">
            <Logo />
            <nav aria-label="Principal" className="hidden items-center gap-0.5 lg:flex">
              {navItems.map((item) => (
                <Link key={item.href} href={item.href} aria-current={isActive(item.href) ? 'page' : undefined} className="site-nav-link">
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="site-bar-stub">
            <ThemeToggle />
            <div className="hidden items-center gap-1 lg:flex">{accountActions}</div>
            <button
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-controls="menu-movil"
              aria-label={open ? 'Cerrar menú' : 'Abrir menú'}
              className="flex items-center justify-center lg:hidden"
            >
              {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
            </button>
          </div>
        </div>

        {open && (
          <div id="menu-movil" className="site-sheet lg:hidden">
            <nav aria-label="Principal (móvil)" className="flex flex-col">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  aria-current={isActive(item.href) ? 'page' : undefined}
                  className="site-nav-link text-xl"
                >
                  {item.label}
                </Link>
              ))}
              <div className="mt-3 grid gap-2 border-t-2 border-dashed border-[color:var(--border-strong)] pt-4 [&>a]:w-full">{accountActions}</div>
            </nav>
          </div>
        )}
      </div>
    </header>
  );
}
