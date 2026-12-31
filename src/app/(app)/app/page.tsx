import Link from 'next/link';
import { Ticket } from 'lucide-react';
import { requirePageUser } from '@/lib/auth/get-user';
import { formatPrice } from '@/lib/format';
import { balanceForPurchase } from '@/lib/queries/balance';
import { loadInReview, loadOpenPrizes, loadParticipations, loadTodos } from '@/lib/queries/participations';
import { listPublicRaffles } from '@/lib/queries/public';
import { ParticipationCard, PaymentRows } from '@/components/app/participation-card';
import { TodoList } from '@/components/app/todo-list';
import { PrizeClaim } from '@/components/raffles/prize-claim';
import { RaffleCard } from '@/components/raffles/raffle-card';
import { Card, EmptyState } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

/** Sorteos en juego que caben en el inicio; los demás, en Mis boletos */
const SHOWN = 2;

export default async function ParticipantHomePage() {
  const user = await requirePageUser('/app');
  const now = new Date();
  const [todos, playing, prizes, openRaffles, reviewing, balanceCents] = await Promise.all([
    loadTodos(user.id, now),
    loadParticipations(user.id, 'en-juego', 1, now),
    loadOpenPrizes(user.id, now),
    listPublicRaffles({}, 3),
    loadInReview(user.id),
    balanceForPurchase(user.id),
  ]);
  const claims = prizes.map((win) => (
    <PrizeClaim key={win.id} prize={win} contact={{ phone: user.phoneNumber ?? null, email: user.email }} />
  ));

  const pending = todos.length;
  // El próximo con números propios; si no hay, el primero en que participa
  const next = playing.rows.find((item) => item.tickets.length > 0 && !item.excluded) ?? null;
  const others = playing.rows.filter((item) => item !== next && item.tickets.length > 0).slice(0, SHOWN);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-10">
      <div>
        <h1 className="text-2xl font-extrabold [overflow-wrap:anywhere] sm:text-3xl">Hola, {user.fullName.split(' ')[0]}</h1>
        <p className="mt-1 text-[color:var(--muted-foreground)]">{pending === 0 ? 'Tienes todo al día.' : pending === 1 ? 'Tienes una cosa por resolver.' : `Tienes ${pending} cosas por resolver.`}</p>
        {balanceCents !== null && <p className="mt-1">Saldo: <strong className="tabular-nums">{formatPrice(balanceCents / 100)}</strong> · <Link href="/app/saldo" className="inline-flex min-h-11 items-center font-semibold underline">Recargar</Link></p>}
      </div>
      {claims.length > 0 && <div className="space-y-4">{claims}</div>}
      <TodoList todos={todos.filter((todo) => todo.kind !== 'prize')} />

      {reviewing.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">En revisión</h2>
          <Card className="px-5 [&>ul]:border-0"><PaymentRows payments={reviewing} /></Card>
          <p className="text-sm text-[color:var(--muted-foreground)]">Te avisamos apenas {reviewing.length === 1 ? 'lo aprobemos' : 'los aprobemos'}. No tienes que hacer nada más.</p>
        </section>
      )}

      {next && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Tu próximo sorteo</h2>
          <ParticipationCard item={next} brief />
        </section>
      )}
      {others.length > 0 && (
        <section className="space-y-3">
          <SectionTitle title="También participas en" href="/app/boletos" link={`Ver los ${playing.total}`} />
          {others.map((item) => <ParticipationCard key={item.id} item={item} brief />)}
        </section>
      )}

      {openRaffles.length > 0 ? (
        <section className="space-y-4">
          <SectionTitle title="Sorteos abiertos" href="/app/sorteos" link="Ver todos" />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {openRaffles.map((raffle) => <RaffleCard key={raffle.id} raffle={raffle} href={`/app/sorteos/${raffle.id}`} />)}
          </div>
        </section>
      ) : playing.total === 0 && (
        <EmptyState icon={Ticket} title="Ahora no hay sorteos abiertos" description="Te avisaremos por aquí y por correo cuando abramos uno, si tienes activadas las novedades." />
      )}
    </div>
  );
}

function SectionTitle({ title, href, link }: { title: string; href: string; link: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4">
      <h2 className="text-lg font-bold">{title}</h2>
      <Link href={href} className="inline-flex min-h-11 items-center text-sm font-semibold underline">{link}</Link>
    </div>
  );
}
