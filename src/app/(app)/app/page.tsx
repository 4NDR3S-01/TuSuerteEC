import { Ticket } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth/get-user';
import { timeLeft } from '@/lib/format';
import { loadParticipations, loadTodos } from '@/lib/queries/participations';
import { listPublicRaffles } from '@/lib/queries/public';
import { ParticipationCard } from '@/components/app/participation-card';
import { TodoList } from '@/components/app/todo-list';
import { PrizeClaim } from '@/components/raffles/prize-claim';
import { RaffleCard } from '@/components/raffles/raffle-card';
import { ButtonLink, EmptyState, SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

/** Sorteos en juego que caben en el inicio; los demás, en Mis participaciones */
const SHOWN = 3;

export default async function ParticipantHomePage() {
  const user = await requirePageUser('/app');
  const now = new Date();
  const [todos, playing, prizes, openRaffles] = await Promise.all([
    loadTodos(user.id, now),
    loadParticipations(user.id, 'en-juego', 1, now),
    prisma.winners.findMany({
      where: { user_id: user.id, status: { notIn: ['forfeited', 'prize_delivered'] } },
      orderBy: { claim_deadline: { sort: 'asc', nulls: 'last' } },
      select: { id: true, status: true, prize_position: true, claim_deadline: true, raffles: { select: { title: true, prize_description: true } } },
    }),
    listPublicRaffles({}, 3),
  ]);
  const claims = prizes.map((win) => (
    <PrizeClaim
      key={win.id}
      prize={{
        id: win.id, status: win.status, position: win.prize_position, deadline: win.claim_deadline?.toISOString() ?? null,
        left: win.claim_deadline ? timeLeft(win.claim_deadline, now) : null, raffleTitle: win.raffles.title, description: win.raffles.prize_description,
      }}
      contact={{ phone: user.phoneNumber ?? null, email: user.email }}
    />
  ));

  return (
    <div className="mx-auto w-full max-w-5xl space-y-10">
      <h1 className="text-2xl font-extrabold [overflow-wrap:anywhere] sm:text-3xl">Hola, {user.fullName.split(' ')[0]}</h1>
      {claims.length > 0 && <div className="space-y-4">{claims}</div>}
      <TodoList todos={todos.filter((todo) => todo.kind !== 'prize')} />

      <section className="space-y-4">
        <SectionHeader title="Tus sorteos en juego" action={playing.total > SHOWN ? <ButtonLink href="/app/participaciones" variant="secondary">Ver los {playing.total}</ButtonLink> : undefined} />
        {playing.rows.length === 0 ? (
          <EmptyState icon={Ticket} title="Todavía no participas en sorteos abiertos" description="Elige un sorteo y compra tus boletos en minutos." action={<ButtonLink href="/app/sorteos">Ver sorteos</ButtonLink>} />
        ) : (
          playing.rows.slice(0, SHOWN).map((item) => <ParticipationCard key={item.id} item={item} brief />)
        )}
      </section>

      {openRaffles.length > 0 && (
        <section className="space-y-4">
          <SectionHeader title="Sorteos abiertos" action={<ButtonLink href="/app/sorteos" variant="secondary">Ver todos</ButtonLink>} />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {openRaffles.map((raffle) => <RaffleCard key={raffle.id} raffle={raffle} href={`/app/sorteos/${raffle.id}`} />)}
          </div>
        </section>
      )}
    </div>
  );
}
