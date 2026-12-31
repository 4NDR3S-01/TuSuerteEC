import { inForce } from '@/lib/subscriptions/terms';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Clock, Sparkles, Trophy } from 'lucide-react';
import { prisma } from '../../../../../lib/db';
import { requirePageUser } from '../../../../../lib/auth/get-user';
import { can } from '../../../../../lib/auth/roles';
import { PURCHASE_SELECT, awaitingProof, toPurchase } from '../../../../../lib/payments/purchase';
import { ticketsHeldOrPending } from '../../../../../lib/raffle/entries';
import { PurchaseSteps } from '../../../../../components/payments/purchase-steps';
import { TEAM_CANNOT_BUY } from '../../../../../lib/payments/requests';
import { fetchActivePaymentMethods } from '../../../../../lib/payments/server';
import { getPublicRaffle } from '../../../../../lib/queries/public';
import { ENTRY_MODES, PAYMENT_STATUS, formatDateTime, formatPrice, prizeCategory } from '../../../../../lib/raffle/labels';
import { GoalProgress } from '../../../../../components/raffles/goal-progress';
import { publicState } from '../../../../../lib/raffle/public-state';
import { RaffleStateNotice } from '../../../../../components/raffles/raffle-state-notice';
import { RaffleFacts } from '../../../../../components/raffles/raffle-facts';
import { RafflePurchasePanel } from '../../../../../components/raffles/raffle-purchase-panel';
import { FavoriteButton } from '../../../../../components/raffles/favorite-button';
import { ShareButtons } from '../../../../../components/raffles/share-buttons';
import { Badge, ButtonLink, Card, Notice } from '../../../../../components/ui/kit';
import { SITE } from '../../../../../config/site';
import { plural } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function ParticipantRafflePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requirePageUser(`/app/sorteos/${id}`);
  const raffle = await getPublicRaffle(id);
  if (!raffle) notFound();

  const [entries, pending, favorite, subscription, paymentMethods, referral, unfinished, held] = await Promise.all([
    prisma.raffle_entries.findMany({
      where: { raffle_id: raffle.id, user_id: user.id },
      orderBy: { ticket_number: 'asc' },
      select: { id: true, ticket_number: true, entry_source: true, is_winner: true },
    }),
    prisma.payment_transactions.findMany({
      where: { raffle_id: raffle.id, user_id: user.id, status: { in: ['pending', 'rejected'] } },
      orderBy: { created_at: 'desc' },
      take: 5,
      select: { id: true, status: true, amount: true, created_at: true, rejection_reason: true, metadata: true },
    }),
    prisma.raffle_favorites.findUnique({ where: { user_id_raffle_id: { user_id: user.id, raffle_id: raffle.id } } }),
    prisma.subscriptions.findFirst({
      where: { user_id: user.id, ...inForce(new Date()) },
      select: { id: true },
    }),
    fetchActivePaymentMethods('raffles'),
    prisma.profiles.findUnique({ where: { id: user.id }, select: { referral_code: true } }),
    prisma.payment_transactions.findFirst({ where: { raffle_id: raffle.id, user_id: user.id, ...awaitingProof(new Date()) }, select: PURCHASE_SELECT }),
    ticketsHeldOrPending(prisma, raffle.id, user.id),
  ]);

  const remainingAllowance = raffle.max_entries_per_user ? Math.max(0, raffle.max_entries_per_user - held.entries - held.pendingTickets) : null;

  const category = prizeCategory(raffle.prize_category);
  const state = publicState(raffle, new Date());
  const isOpen = state.key === 'open';
  const sellsTickets = raffle.entry_mode !== 'subscribers_only';
  const shareUrl = `${SITE.url}/sorteos/${raffle.id}${referral?.referral_code ? `?ref=${referral.referral_code}` : ''}`;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <Link href="/app/sorteos" className="inline-flex items-center gap-1.5 text-sm font-medium text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]">
        <ArrowLeft className="size-4" aria-hidden /> Sorteos
      </Link>

      {/* En móvil el orden es: premio → compra → detalles; en escritorio la compra queda fija a la derecha */}
      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-8">
        <div className="space-y-6 lg:col-start-1 lg:row-start-1">
          <Card className="overflow-hidden">
            {raffle.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={raffle.image_url} alt={`Premio: ${raffle.prize_description}`} className="aspect-[16/9] w-full object-cover" />
            ) : (
              <div className="flex aspect-[16/9] items-center justify-center" style={{ background: 'var(--hero-gradient)' }}>
                <category.icon className="size-20 text-white/80" strokeWidth={1.25} aria-hidden />
              </div>
            )}
            <div className="space-y-3 p-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={state.tone}>{state.label}</Badge>
                <Badge><category.icon aria-hidden /> {category.label}</Badge>
              </div>
              <h1 className="text-2xl font-extrabold sm:text-3xl">{raffle.title}</h1>
              <p className="flex items-start gap-2 text-[color:var(--muted-foreground)]">
                <Trophy className="mt-0.5 size-5 shrink-0 text-[color:var(--accent-text)]" aria-hidden /> {raffle.prize_description}
              </p>
              {raffle.description && <p className="whitespace-pre-line text-sm text-[color:var(--muted-foreground)]">{raffle.description}</p>}
            </div>
          </Card>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
          <Card className="space-y-5 p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold">{isOpen && sellsTickets ? 'Comprar boletos' : 'Participación'}</h2>
              {isOpen && <FavoriteButton raffleId={raffle.id} initialFavorite={Boolean(favorite)} isAuthenticated />}
            </div>

            <GoalProgress percent={raffle.goal_percent} rule={{ postponeDays: raffle.postpone_days, postponed: raffle.postponed_count > 0 }} />

            {!isOpen && unfinished ? (
              <PurchaseSteps purchase={toPurchase(unfinished)} existing />
            ) : isOpen && !can(user.role, 'raffles.participate') ? (
              <Notice tone="info">{TEAM_CANNOT_BUY}</Notice>
            ) : isOpen ? (
              <>
                {raffle.entry_mode !== 'tickets_only' && (
                  <Notice tone={subscription ? 'success' : 'info'} icon={Sparkles}>
                    {subscription
                      ? 'Tu plan activo te da una participación automática en este sorteo (si no superas el límite de sorteos simultáneos de tu plan).'
                      : 'Con un plan activo participarías automáticamente en este sorteo.'}
                    {!subscription && (
                      <> <Link href="/app/planes" className="font-semibold underline">Ver planes</Link></>
                    )}
                  </Notice>
                )}
                {sellsTickets ? (
                  <RafflePurchasePanel
                    raffleId={raffle.id}
                    ticketPrice={raffle.ticket_price ?? 0}
                    remainingAllowance={remainingAllowance}
                    paymentMethods={paymentMethods}
                    current={unfinished && toPurchase(unfinished)}
                  />
                ) : (
                  !subscription && <ButtonLink href="/app/planes" block>Elegir un plan</ButtonLink>
                )}
              </>
            ) : state.key === 'drawn' || state.key === 'completed' ? (
              <>
                <Notice tone="info" icon={Trophy}>El sorteo ya se realizó.</Notice>
                <ButtonLink href={`/resultados/${raffle.id}`} block>Ver resultados y verificar</ButtonLink>
              </>
            ) : (
              <RaffleStateNotice raffle={raffle} />
            )}
          </Card>

          <Card className="space-y-3 p-6">
            <p className="text-sm font-semibold">Invita a tus amigos</p>
            <p className="text-xs text-[color:var(--muted-foreground)]">El enlace incluye tu código: si alguien se registra con él y completa su primer pago, recibes un descuento.</p>
            <ShareButtons url={shareUrl} title={raffle.title} />
          </Card>
        
        </aside>

        <div className="space-y-6 lg:col-start-1 lg:row-start-2">
          <section className="space-y-3">
            <h2 className="text-lg font-bold">Mis participaciones</h2>
            {entries.length === 0 && pending.length === 0 ? (
              <p className="text-sm text-[color:var(--muted-foreground)]">Aún no participas en este sorteo.</p>
            ) : (
              <Card className="space-y-4 p-5">
                {entries.length > 0 && (
                  <div>
                    <p className="text-sm text-[color:var(--muted-foreground)]">{plural(entries.length, 'boleto activo', 'boletos activos')}</p>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {entries.map((entry) => (
                        <li key={entry.id}>
                          <Badge tone={entry.is_winner ? 'success' : entry.entry_source === 'subscription' ? 'info' : 'accent'} className="font-mono text-sm">
                            #{entry.ticket_number}
                            {entry.entry_source === 'subscription' && <Sparkles aria-label="Por suscripción" />}
                            {entry.is_winner && <Trophy aria-label="Ganador" />}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {pending.map((payment) => {
                  const paymentStatus = PAYMENT_STATUS[payment.status];
                  const ticketsRequested = Number((payment.metadata as { tickets_requested?: number } | null)?.tickets_requested) || 1;
                  return (
                    <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[color:var(--muted)]/60 p-3 text-sm">
                      <span>
                        {plural(ticketsRequested, 'boleto')} · {formatPrice(payment.amount)} · {formatDateTime(payment.created_at)}
                        {payment.rejection_reason && <span className="block text-xs text-[color:var(--danger)]">Motivo: {payment.rejection_reason}</span>}
                      </span>
                      <Badge tone={paymentStatus.tone}>{payment.status === 'pending' ? <Clock aria-hidden /> : null}{paymentStatus.label}</Badge>
                    </div>
                  );
                })}
              </Card>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold">Condiciones</h2>
            <RaffleFacts raffle={raffle} />
            <p className="text-sm text-[color:var(--muted-foreground)]">{ENTRY_MODES[raffle.entry_mode]?.description}</p>
            {raffle.terms && <Card className="whitespace-pre-line p-5 text-sm text-[color:var(--muted-foreground)]">{raffle.terms}</Card>}
            <p className="text-sm text-[color:var(--muted-foreground)]">
              Consulta las <Link href="/bases" className="font-semibold text-[color:var(--accent-text)] hover:underline">bases generales</Link>
              {['closed', 'drawn', 'completed'].includes(raffle.status) && (
                <> y <Link href={`/resultados/${raffle.id}`} className="font-semibold text-[color:var(--accent-text)] hover:underline">cómo verificar el resultado</Link></>
              )}.
            </p>
          </section>
        </div>

      </div>
    </div>
  );
}
