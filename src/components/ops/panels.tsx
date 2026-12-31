'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Bell, CreditCard, Gift, Globe, Home, Inbox, KeyRound, Megaphone, Receipt, Settings, Ticket, Trophy, UserPlus, Users, Wallet } from 'lucide-react';
import { OpsShell, type OpsNavItem } from './ops-shell';
import { NotificationsBell, useUnreadNotices } from '../notifications/notifications-bell';

const ADMIN_NAV: OpsNavItem[] = [
  { href: '/administrador', label: 'Hoy', icon: Inbox, exact: true },
  { href: '/administrador/sorteos', label: 'Sorteos', icon: Gift },
  { href: '/administrador/dinero/pagos', label: 'Dinero', icon: Wallet, section: '/administrador/dinero', counts: ['payments', 'refunds'] },
  { href: '/administrador/personas', label: 'Personas', icon: Users, section: '/administrador/personas', counts: ['winners'] },
  { href: '/administrador/promocion/descuentos', label: 'Promoción', icon: Megaphone, section: '/administrador/promocion' },
  { href: '/administrador/sitio', label: 'Sitio web', icon: Globe },
  { href: '/administrador/ajustes/plazos', label: 'Ajustes', icon: Settings, section: '/administrador/ajustes' },
];

const STAFF_NAV: OpsNavItem[] = [
  { href: '/staff', label: 'Hoy', icon: Inbox, exact: true },
  { href: '/staff/pagos', label: 'Pagos', icon: Receipt, counts: ['payments'] },
  { href: '/staff/ganadores', label: 'Ganadores', icon: Trophy, counts: ['winners'] },
  { href: '/staff/sorteos', label: 'Sorteos', icon: Gift },
  { href: '/staff/cuenta', label: 'Mi cuenta', icon: KeyRound },
];

const PARTICIPANT_NAV: OpsNavItem[] = [
  { href: '/app', label: 'Inicio', icon: Home, exact: true },
  { href: '/app/sorteos', label: 'Sorteos', icon: Gift },
  { href: '/app/boletos', label: 'Mis boletos', short: 'Boletos', icon: Ticket },
  { href: '/app/pagos', label: 'Pagos', icon: Receipt },
  { href: '/app/saldo', label: 'Saldo', icon: Wallet },
  { href: '/app/referidos', label: 'Invita y gana', icon: UserPlus },
  { href: '/app/planes', label: 'Plan', icon: CreditCard },
  { href: '/app/avisos', label: 'Avisos', icon: Bell },
  { href: '/app/cuenta', label: 'Mi cuenta', icon: Settings },
];

type PanelProps = { children: ReactNode; mustChangePassword?: boolean };

export function ParticipantPanel({ children, subscription, balance }: { children: ReactNode; /** Muestra «Saldo» */ balance: boolean; subscription: { planName: string; renewalDate: string } | null }) {
  const unread = useUnreadNotices();
  return (
    <OpsShell
      basePath="/app"
      title="Mi cuenta"
      nav={balance ? PARTICIPANT_NAV : PARTICIPANT_NAV.filter((item) => item.href !== '/app/saldo')}
      mainHrefs={['/app', '/app/sorteos', '/app/boletos', '/app/pagos']}
      counters={{ '/app/avisos': unread }}
      headerActions={<NotificationsBell count={unread} />}
      sidebarFooter={
        <div className="mx-3 mb-2 text-xs">
          {subscription ? (
            <>
              <p className="font-semibold text-[color:var(--foreground)]">Plan {subscription.planName}</p>
              <p className="text-[color:var(--muted-foreground)]">Vigente hasta el {subscription.renewalDate}</p>
            </>
          ) : (
            <p className="text-[color:var(--muted-foreground)]">Sin plan activo · <Link href="/app/planes" className="font-semibold text-[color:var(--accent-text)] underline">Ver planes</Link></p>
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
    <OpsShell basePath="/administrador" title="Administración" nav={ADMIN_NAV} mainHrefs={['/administrador', '/administrador/sorteos', '/administrador/dinero/pagos', '/administrador/personas']} accountHref="/administrador/ajustes/cuenta" mustChangePassword={mustChangePassword}>
      {children}
    </OpsShell>
  );
}

export function StaffPanel({ children, mustChangePassword }: PanelProps) {
  return (
    <OpsShell basePath="/staff" title="Panel operativo" nav={STAFF_NAV} mainHrefs={['/staff', '/staff/pagos', '/staff/ganadores', '/staff/sorteos']} mustChangePassword={mustChangePassword}>
      {children}
    </OpsShell>
  );
}
