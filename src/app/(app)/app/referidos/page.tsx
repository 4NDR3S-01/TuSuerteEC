import Link from 'next/link';
import { Gift } from 'lucide-react';
import { requirePageUser } from '@/lib/auth/get-user';
import { can } from '@/lib/auth/roles';
import { formatDate, formatPrice, plural } from '@/lib/format';
import { chooseRewards, totalOf } from '@/lib/marketing/rewards';
import { TEAM_CANNOT_BUY } from '@/lib/payments/requests';
import { loadMyReferrals, type RewardState } from '@/lib/queries/referrals';
import { ShareButtons } from '@/components/raffles/share-buttons';
import { Badge, Card, EmptyState, Notice, SectionHeader, type BadgeTone } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

const STATES: Record<RewardState, { label: string; tone: BadgeTone }> = {
  available: { label: 'Disponible', tone: 'success' },
  reserved: { label: 'En una compra', tone: 'warning' },
  used: { label: 'Usado', tone: 'neutral' },
  expired: { label: 'Vencido', tone: 'neutral' },
  voided: { label: 'Sin efecto', tone: 'neutral' },
};
/** Compra con la que se explica el ejemplo */
const EXAMPLE_CENTS = 2000;

export default async function ReferralsPage() {
  const user = await requirePageUser('/app/referidos');
  const { code, link, invited, bought, month, rewards, usable, settings } = await loadMyReferrals(user.id);
  const cap = { capPercent: settings.capPercent, capCents: settings.capCents };
  const money = (cents: number) => formatPrice(cents / 100);
  const saving = totalOf(chooseRewards(usable, EXAMPLE_CENTS, cap));
  const friendPays = EXAMPLE_CENTS - Math.round((EXAMPLE_CENTS * settings.friendPercent) / 100);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-8">
      <SectionHeader as="h1" title="Invita y gana" description={settings.enabled ? `Ganas ${settings.percent} % de descuento por cada persona que invites y compre.` : undefined} />

      {!can(user.role, 'raffles.participate') && <Notice tone="info">{TEAM_CANNOT_BUY}</Notice>}
      {!settings.enabled && <Notice tone="warning" title="El programa está en pausa">Por ahora no se ganan descuentos nuevos. Los que ya tienes sirven hasta que venzan.</Notice>}

      {settings.enabled && (
        <Card className="space-y-4 p-5 sm:p-6">
          <h2 className="text-lg font-bold">Comparte tu enlace</h2>
          <p className="break-all rounded-xl bg-[color:var(--muted)] px-4 py-3 font-mono text-sm">{link}</p>
          <ShareButtons url={link} title="TuSuerte" text={`Te invito a TuSuerte, sorteos con resultados verificables. Regístrate con mi enlace${settings.friendPercent > 0 ? ` y tienes ${settings.friendPercent} % en tu primera compra` : ''}:`} />
          <p className="text-sm text-[color:var(--muted-foreground)]">Tu código es <strong className="font-mono text-[color:var(--foreground)]">{code}</strong>. {invited === 0 ? 'Todavía nadie se registró con él.' : `Se ${invited === 1 ? 'registró 1 persona' : `registraron ${invited} personas`} con él y ${bought === 1 ? 'compró 1' : `compraron ${bought}`}.`}</p>
        </Card>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Tus descuentos</h2>
        {usable.length > 0 && (
          <Notice tone="success" title={`Tienes ${plural(usable.length, 'descuento')} para usar`}>
            Se aplican solos al comprar. En una compra de {money(EXAMPLE_CENTS)} te ahorras {money(saving)} y pagas {money(EXAMPLE_CENTS - saving)}. <Link href="/app/sorteos" className="font-semibold underline">Ver sorteos</Link>
          </Notice>
        )}
        {rewards.length > 0 ? (
          <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
            {rewards.map((reward) => (
              <li key={reward.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div>
                  <p className="font-semibold">{reward.percent} % · {reward.name}</p>
                  <p className="text-sm text-[color:var(--muted-foreground)]">
                    {reward.paymentId ? <Link href={`/app/pagos/${reward.paymentId}`} className="underline">Ver la compra</Link>
                      : reward.state === 'voided' ? 'La compra que lo originó se deshizo o ya hiciste tu primera compra.'
                        : `${reward.state === 'expired' ? 'Venció' : 'Vence'} el ${formatDate(reward.validUntil)}`}
                  </p>
                </div>
                <Badge tone={STATES[reward.state].tone}>{STATES[reward.state].label}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Gift} title="Todavía no tienes descuentos" description="Aparecen aquí cuando una persona que invitaste hace su primera compra." />
        )}
      </section>

      {settings.enabled && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Cómo funciona</h2>
          <dl className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
            {[
              ...(settings.friendPercent > 0 ? [['Tu amigo', `Tiene ${settings.friendPercent} % en su primera compra. Si compra ${money(EXAMPLE_CENTS)}, paga ${money(friendPays)}.`]] : []),
              ['Tú', `Ganas ${settings.percent} % cuando aprobamos esa compra${settings.minPaymentCents > 0 ? `, si pagó ${money(settings.minPaymentCents)} o más` : ''}.`],
              ['Se suman', `Hasta ${settings.capPercent} % y nunca más de ${money(settings.capCents)} por compra. Solo se gastan los necesarios; los demás se guardan.`],
              ['Cuánto duran', `${plural(settings.validityDays, 'día')} cada uno.`],
              ['Con un código', 'No se suman a un código promocional: usamos lo que más te descuente.'],
              ['Límite', `${settings.monthlyLimit} premios al mes. Este mes llevas ${month}. No hay premio entre cuentas con el mismo teléfono o la misma cuenta bancaria.`],
            ].map(([term, detail]) => (
              <div key={term} className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr]">
                <dt className="font-semibold">{term}</dt>
                <dd className="text-[color:var(--muted-foreground)]">{detail}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
