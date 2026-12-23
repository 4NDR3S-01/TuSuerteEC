import type { ReactNode } from 'react';
import { SectionTabs } from '@/components/ops/section-tabs';

const TABS = [
  { href: '/administrador/sorteos', label: 'Lista' },
  { href: '/administrador/sorteos/calendario', label: 'Calendario' },
  { href: '/administrador/sorteos/transmisiones', label: 'Transmisiones' },
];

export default function SectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SectionTabs label="Sorteos" tabs={TABS} />
      {children}
    </>
  );
}
