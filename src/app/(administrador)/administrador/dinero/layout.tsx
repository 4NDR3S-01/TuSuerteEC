import type { ReactNode } from 'react';
import { SectionTabs } from '@/components/ops/section-tabs';

const TABS = [
  { href: '/administrador/dinero/pagos', label: 'Pagos' },
  { href: '/administrador/dinero/devoluciones', label: 'Devoluciones' },
  { href: '/administrador/dinero/saldos', label: 'Saldos' },
  { href: '/administrador/dinero/ingresos', label: 'Ingresos' },
];

export default function SectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SectionTabs label="Dinero" tabs={TABS} />
      {children}
    </>
  );
}
