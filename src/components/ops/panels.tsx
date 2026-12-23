'use client';

import type { ReactNode } from 'react';
import { CreditCard, Gift, Home, Inbox, KeyRound, Megaphone, Receipt, Settings, Ticket, Trophy, UserPlus, Users, Wallet } from 'lucide-react';
import { OpsShell, type OpsNavItem } from './ops-shell';
import { NotificationsBell } from '../notifications/notifications-bell';
import { useAuthContext } from '../auth/auth-provider';

const ADMIN_NAV: OpsNavItem[] = [
  { href: '/administrador', label: 'Hoy', icon: Inbox, exact: true },
  { href: '/administrador/sorteos', label: 'Sorteos', icon: Gift },
  { href: '/administrador/dinero/pagos', label: 'Dinero', icon: Wallet, section: '/administrador/dinero' },
  { href: '/administrador/personas/participantes', label: 'Personas', icon: Users, section: '/administrador/personas' },
  { href: '/administrador/promocion/descuentos', label: 'Promoción', icon: Megaphone, section: '/administrador/promocion' },
  { href: '/administrador/ajustes/plazos', label: 'Ajustes', icon: Settings, section: '/administrador/ajustes' },
];

const STAFF_NAV: OpsNavItem[] = [
  { href: '/staff', label: 'Hoy', icon: Inbox, exact: true },
  { href: '/staff/sorteos', label: 'Sorteos', icon: Gift },
  { href: '/staff/pagos', label: 'Pagos', icon: Receipt },
  { href: '/staff/ganadores', label: 'Ganadores', icon: Trophy },
  { href: '/staff/cuenta', label: 'Mi cuenta', icon: KeyRound },
];

const PARTICIPANT_NAV: OpsNavItem[] = [
  { href: '/app', label: 'Inicio', icon: Home, exact: true },
  { href: '/app/sorteos', label: 'Sorteos', icon: Gift },
  { href: '/app/participaciones', label: 'Mis participaciones', short: 'Participo', icon: Ticket },
  { href: '/app/planes', label: 'Planes', icon: CreditCard },
  { href: '/app/referidos', label: 'Invita y gana', icon: UserPlus },
  { href: '/app/cuenta', label: 'Mi cuenta', icon: Settings },
];

type PanelProps = { children: ReactNode; mustChangePassword?: boolean };

export function ParticipantPanel({ children, subscription }: { children: ReactNode; subscription: { planName: string; renewalDate: string } | null }) {
  const { user } = useAuthContext();
  return (
    <OpsShell
      basePath="/app"
      title="Mi cuenta"
      nav={PARTICIPANT_NAV}
      mainHrefs={['/app', '/app/sorteos', '/app/participaciones']}
      headerActions={user ? <NotificationsBell userId={user.id} /> : null}
      sidebarFooter={
        <div className="mx-3 mb-2 rounded-xl bg-[color:var(--muted)] p-3 text-xs">
          {subscription ? (
            <>
              <p className="font-semibold text-[color:var(--foreground)]">Plan {subscription.planName}</p>
              <p className="text-[color:var(--muted-foreground)]">Vigente hasta el {subscription.renewalDate}</p>
            </>
          ) : (
            <p className="text-[color:var(--muted-foreground)]">Sin plan activo · <a href="/app/planes" className="font-semibold text-[color:var(--accent-text)]">Ver planes</a></p>
          )}
        </div>
      }
    >
      {children}
    </OpsShell>
  );
}

export function AdminPanel({ children, mustChangePassword }: PanelProps) {
  return (
    <OpsShell basePath="/administrador" title="Administración" nav={ADMIN_NAV} mainHrefs={['/administrador', '/administrador/sorteos', '/administrador/dinero/pagos']} accountHref="/administrador/ajustes/cuenta" mustChangePassword={mustChangePassword}>
      {children}
    </OpsShell>
  );
}

export function StaffPanel({ children, mustChangePassword }: PanelProps) {
  return (
    <OpsShell basePath="/staff" title="Panel operativo" nav={STAFF_NAV} mainHrefs={['/staff', '/staff/pagos', '/staff/ganadores']} mustChangePassword={mustChangePassword}>
      {children}
    </OpsShell>
  );
}
