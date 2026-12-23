'use client';

import Link from 'next/link';
import { Menu } from 'lucide-react';
import type { OpsNavItem } from './ops-shell';
import { cn } from '../../lib/utils';

const cell = 'flex min-h-14 flex-1 flex-col items-center justify-center gap-1 px-1 text-xs font-semibold';

/** Barra inferior en celular: las tres secciones más usadas y el menú completo */
export function BottomNav({ label, items, isActive, menuOpen, onMore }: { label: string; items: OpsNavItem[]; isActive: (item: OpsNavItem) => boolean; menuOpen: boolean; onMore: () => void }) {
  return (
    <nav aria-label={label} className="fixed inset-x-0 bottom-0 z-40 flex border-t border-[color:var(--border)] bg-[color:var(--card)] pb-[env(safe-area-inset-bottom)] lg:hidden">
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={isActive(item) ? 'page' : undefined} className={cn(cell, isActive(item) ? 'text-[color:var(--foreground)]' : 'text-[color:var(--muted-foreground)]')}>
          <item.icon className="size-5" aria-hidden />
          <span className={cn(isActive(item) && 'underline decoration-2 underline-offset-4')}>{item.short ?? item.label}</span>
        </Link>
      ))}
      <button type="button" onClick={onMore} aria-expanded={menuOpen} className={cn(cell, 'text-[color:var(--muted-foreground)]')}>
        <Menu className="size-5" aria-hidden /> Más
      </button>
    </nav>
  );
}
