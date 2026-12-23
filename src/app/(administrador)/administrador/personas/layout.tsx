import type { ReactNode } from 'react';
import { SectionTabs } from '@/components/ops/section-tabs';

const TABS = [
  { href: '/administrador/personas/participantes', label: 'Participantes' },
  { href: '/administrador/personas/ganadores', label: 'Ganadores' },
  { href: '/administrador/personas/equipo', label: 'Equipo' },
];

export default function SectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SectionTabs label="Personas" tabs={TABS} />
      {children}
    </>
  );
}
