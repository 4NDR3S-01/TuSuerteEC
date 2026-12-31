'use client';

import Link from 'next/link';
import { Menu } from 'lucide-react';
import type { OpsNavItem } from './ops-shell';
import { cn } from '../../lib/utils';

const cell = 'flex min-h-14 min-w-0 flex-1 flex-col border-t-[3px] border-transparent items-center justify-center gap-1 px-1 text-xs font-semibold';

/** Barra inferior en celular: las cuatro secciones más usadas y el menú completo */
export function BottomNav({ label, items, isActive, countOf, menuOpen, onMore }: { label: string; items: OpsNavItem[]; isActive: (item: OpsNavItem) => boolean; countOf: (item: OpsNavItem) => number; menuOpen: boolean; onMore: () => void }) {
  return (
    <nav aria-label={label} className="fixed inset-x-0 bottom-0 z-40 flex border-t border-[color:var(--border)] bg-[color:var(--card)] pb-[env(safe-area-inset-bottom)] lg:hidden">
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={isActive(item) ? 'page' : undefined} className={cn(cell, isActive(item) ? 'border-[color:var(--accent)] text-[color:var(--foreground)]' : 'text-[color:var(--muted-foreground)]')}>
          <span className="relative"><item.icon className="size-5" aria-hidden /><span className="absolute -top-2 left-3"><NavCount value={countOf(item)} /></span></span>
          <span>{item.short ?? item.label}</span>
        </Link>
      ))}
      <button type="button" onClick={onMore} aria-expanded={menuOpen} className={cn(cell, 'text-[color:var(--muted-foreground)]')}>
        <Menu className="size-5" aria-hidden /> Más
      </button>
    </nav>
  );
}

export function NavCount({ value }: { value: number }) {
  if (value === 0) return null;
  return <span className="inline-block min-w-6 rounded-full bg-[color:var(--accent)] px-1.5 text-center text-xs font-bold leading-5 text-[color:var(--accent-foreground)] tabular-nums">{value > 99 ? '99+' : value}<span className="sr-only"> pendientes</span></span>;
}
