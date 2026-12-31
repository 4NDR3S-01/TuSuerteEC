import type { ReactNode } from 'react';
import { SectionTabs } from '@/components/ops/section-tabs';

const TABS = [
  { href: '/administrador/promocion/descuentos', label: 'Descuentos' },
  { href: '/administrador/promocion/referidos', label: 'Invita y gana' },
  { href: '/administrador/promocion/planes', label: 'Planes' },
];

export default function SectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SectionTabs label="Promoción" tabs={TABS} />
      {children}
    </>
  );
}
