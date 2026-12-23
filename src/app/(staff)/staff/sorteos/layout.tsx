import type { ReactNode } from 'react';
import { SectionTabs } from '@/components/ops/section-tabs';

const TABS = [
  { href: '/staff/sorteos', label: 'Lista' },
  { href: '/staff/sorteos/transmisiones', label: 'Transmisiones' },
];

export default function SectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SectionTabs label="Sorteos" tabs={TABS} />
      {children}
    </>
  );
}
