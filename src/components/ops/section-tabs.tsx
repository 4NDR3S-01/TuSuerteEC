'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '../../lib/utils';

export type SectionTab = { href: string; label: string; count?: number };

const base = 'inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-1 text-sm font-semibold transition-colors';

function TabLink({ tab, active }: { tab: SectionTab; active: boolean }) {
  return (
    <Link
      href={tab.href}
      aria-current={active ? 'page' : undefined}
      scroll={false}
      className={cn(base, active ? 'border-[color:var(--foreground)] text-[color:var(--foreground)]' : 'border-transparent text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]')}
    >
      {tab.label}
      {tab.count !== undefined && <span className="rounded-full bg-[color:var(--muted)] px-2 py-0.5 text-xs tabular-nums">{tab.count}</span>}
    </Link>
  );
}

export function TabBar({ label, tabs, isActive }: { label: string; tabs: SectionTab[]; isActive: (tab: SectionTab) => boolean }) {
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto border-b border-[color:var(--border)] px-4 sm:mx-0 sm:px-0">
      <div className="flex w-max gap-6">
        {tabs.map((tab) => <TabLink key={tab.href} tab={tab} active={isActive(tab)} />)}
      </div>
    </nav>
  );
}

/** Pestañas de una sección. En las páginas de detalle no aparecen. */
export function SectionTabs({ label, tabs }: { label: string; tabs: SectionTab[] }) {
  const pathname = usePathname();
  if (!tabs.some((tab) => tab.href === pathname)) return null;
  return <div className="mb-6"><TabBar label={label} tabs={tabs} isActive={(tab) => tab.href === pathname} /></div>;
}

/** Pestañas dentro de una página de detalle: la activa la decide el servidor */
export function DetailTabs({ label, tabs, activeHref }: { label: string; tabs: SectionTab[]; activeHref: string }) {
  return <TabBar label={label} tabs={tabs} isActive={(tab) => tab.href === activeHref} />;
}
