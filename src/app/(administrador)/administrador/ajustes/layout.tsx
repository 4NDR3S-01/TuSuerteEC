import type { ReactNode } from 'react';
import { SectionTabs } from '@/components/ops/section-tabs';

const TABS = [
  { href: '/administrador/ajustes/plazos', label: 'Plazos' },
  { href: '/administrador/ajustes/cobros', label: 'Cobros' },
  { href: '/administrador/ajustes/negocio', label: 'Negocio' },
  { href: '/administrador/ajustes/correo', label: 'Correo' },
  { href: '/administrador/ajustes/registro', label: 'Registro' },
  { href: '/administrador/ajustes/cuenta', label: 'Mi cuenta' },
];

export default function SectionLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SectionTabs label="Ajustes" tabs={TABS} />
      {children}
    </>
  );
}
