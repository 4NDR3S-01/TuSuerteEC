import Link from 'next/link';

import { CloseUps } from '../../components/home/close-ups';
import { FaqAccordion } from '../../components/home/faq-accordion';
import { HowItWorks } from '../../components/home/how-it-works';
import { MoreRaffles } from '../../components/home/more-raffles';
import { PlansGrid } from '../../components/home/plans-grid';
import { PrizeOpening } from '../../components/home/prize-opening';
import { Proof, type LatestResult } from '../../components/home/proof';
import { RaffleNumbers } from '../../components/home/raffle-numbers';
import { BigTitle } from '../../components/site/big-title';
import { SCENE_WRAP, Scene } from '../../components/site/scene';
import { FAQS } from '../../config/help';
import { prisma, toPlain } from '../../lib/db';
import { loadHomeRaffles } from '../../lib/queries/public';
import { formatDate } from '../../lib/raffle/labels';
import { sceneColors } from '../../lib/site/scene-colors';

/** El último sorteo con un ganador que no perdió el premio */
async function loadLatestResult(): Promise<LatestResult | null> {
  const standing = { status: { not: 'forfeited' } };
  const raffle = await prisma.raffles.findFirst({
    where: { status: { in: ['drawn', 'completed'] }, winners: { some: { ...standing, entry_id: { not: null } } } },
    orderBy: { drawn_at: { sort: 'desc', nulls: 'last' } },
    select: {
      id: true,
      title: true,
      drawn_at: true,
      winners: {
        where: { ...standing, entry_id: { not: null } },
        orderBy: { prize_position: 'asc' },
        take: 1,
        select: { raffle_entries: { select: { ticket_number: true } }, profiles: { select: { full_name: true } } },
      },
    },
  });
  const winner = raffle?.winners[0];
  if (!raffle || !winner?.raffle_entries) return null;
  return { id: raffle.id, title: raffle.title, drawnAt: raffle.drawn_at?.toISOString() ?? null, ticket: winner.raffle_entries.ticket_number, winner: winner.profiles.full_name };
}

export default async function HomePage() {
  const now = new Date();
  const [{ featured, others }, plans, latest] = await Promise.all([
    loadHomeRaffles(now),
    prisma.plans.findMany({ where: { is_active: true }, orderBy: { price: 'asc' } }),
    loadLatestResult(),
  ]);

  // Colores: la película empieza en naranja y termina en dorado; el pie de página es azul noche
  const closeUps = featured?.photos.slice(1, 4) ?? [];
  const [openingColor, ...prizeColors] = sceneColors(closeUps.length + 2, 'orange', 'orange');
  const numbersColor = prizeColors[closeUps.length];
  const after = [others.length > 0 && 'more', 'proof', plans.length > 0 && 'plans', 'faq', 'closing'].filter(Boolean);
  const afterColors = sceneColors(after.length, others.length > 0 ? 'paper' : 'orange', 'night');
  const colorOf = (scene: string) => afterColors[after.indexOf(scene)];

  return (
    <>
      {featured ? (
        <>
          <PrizeOpening id={others.length > 0 ? undefined : 'sorteos'} raffle={featured} color={openingColor} now={now} />
          <CloseUps photos={closeUps} colors={prizeColors} />
          <RaffleNumbers raffle={featured} color={numbersColor} />
          <HowItWorks />
        </>
      ) : (
        <HowItWorks opening />
      )}
      <MoreRaffles raffles={others} color={colorOf('more')} now={now} />
      <Proof latest={latest} color={colorOf('proof')} />

      {plans.length > 0 && (
        <Scene id="planes" color={colorOf('plans')}>
          <div className={SCENE_WRAP}>
            <BigTitle className="plans-title">Participa sin comprar cada boleto</BigTitle>
            <p className="mt-6 mb-10 max-w-2xl text-xl leading-relaxed">Con un plan entras solo a los sorteos para suscriptores. Lo pagas por período y no hay cobros automáticos: si no renuevas, simplemente termina.</p>
            <PlansGrid plans={toPlain(plans)} />
          </div>
        </Scene>
      )}

      <Scene id="preguntas" color={colorOf('faq')}>
        <div className={`${SCENE_WRAP} grid gap-x-16 gap-y-8 lg:grid-cols-2`}>
          <div className="lg:sticky lg:top-28 lg:self-start">
            <BigTitle>Antes de participar</BigTitle>
            <p className="mt-6 text-xl">¿Tu duda no está aquí? <Link href="/ayuda" className="font-bold underline underline-offset-4">Escríbenos desde Ayuda</Link>.</p>
          </div>
          <FaqAccordion items={FAQS.slice(0, 6)} />
        </div>
      </Scene>

      <Scene color={colorOf('closing')} className="closing">
        <div className={SCENE_WRAP}>
          <BigTitle>{featured?.draw_date ? `Tu número puede estar en el sorteo del ${formatDate(featured.draw_date)}` : 'Entérate primero del próximo sorteo'}</BigTitle>
          <Link href="/registro" className="site-cta mt-10 inline-flex min-h-16 items-center justify-center rounded-full px-10 text-xl font-bold">Crear cuenta gratis</Link>
        </div>
      </Scene>
    </>
  );
}
