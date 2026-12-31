import type { ReactNode } from 'react';
import { SectionTabs } from '@/components/ops/section-tabs';

const TABS = [
  { href: '/administrador/personas', label: 'Personas' },
  { href: '/administrador/personas/ganadores', label: 'Ganadores' },
];

export default function SectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SectionTabs label="Personas" tabs={TABS} />
      {children}
    </>
  );
}
