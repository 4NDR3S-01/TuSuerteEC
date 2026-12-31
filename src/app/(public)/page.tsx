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
import { prisma, toPlain } from '../../lib/db';
import { loadHomeRaffles } from '../../lib/queries/public';
import { formatDate } from '../../lib/raffle/labels';
import { HOME_QUESTIONS, fillTokens, type HomeSection } from '../../lib/site/documents';
import { sceneColors } from '../../lib/site/scene-colors';
import { loadTexts, tokenValues } from '../../lib/site/store';
import { Fragment, type ReactNode } from 'react';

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
  const [{ featured, others }, plans, latest, texts, help] = await Promise.all([
    loadHomeRaffles(now),
    prisma.plans.findMany({ where: { is_active: true }, orderBy: { price: 'asc' } }),
    loadLatestResult(),
    loadTexts('inicio'),
    loadTexts('ayuda'),
  ]);
  const values = { ...(await tokenValues(texts)), ...(await tokenValues(help)), fecha: featured?.draw_date ? formatDate(featured.draw_date) : '' };
  const copy = (key: string) => fillTokens(texts.fields[key], values);
  const questions = help.questions.slice(0, HOME_QUESTIONS).map((item) => ({ question: item.question, answer: fillTokens(item.answer, values) }));

  // Colores: la película empieza en naranja y termina en dorado; el pie de página es azul noche
  const closeUps = featured?.photos.slice(1, 4) ?? [];
  const [openingColor, ...prizeColors] = sceneColors(closeUps.length + 2, 'orange', 'orange');
  const numbersColor = prizeColors[closeUps.length];
  // Las secciones salen en el orden elegido en Sitio web, sin las ocultas ni las que no tienen qué mostrar
  const present: Record<HomeSection, boolean> = { more: others.length > 0, proof: true, plans: plans.length > 0, faq: questions.length > 0 };
  const shown = texts.sections.filter(({ id, hidden }) => !hidden && present[id]).map(({ id }) => id);
  const showsMore = shown.includes('more');
  const colors = sceneColors(shown.length + 1, shown[0] === 'more' ? 'paper' : 'orange', 'night');

  const sections: Record<HomeSection, (color: (typeof colors)[number]) => ReactNode> = {
    more: (color) => <MoreRaffles title={copy('more_title')} raffles={others} color={color} now={now} />,
    proof: (color) => <Proof copy={copy} latest={latest} color={color} />,
    plans: (color) => (
      <Scene id="planes" color={color}>
        <div className={SCENE_WRAP}>
          <BigTitle className="plans-title">{copy('plans_title')}</BigTitle>
          <p className="mt-6 mb-10 max-w-2xl text-xl leading-relaxed">{copy('plans_text')}</p>
          <PlansGrid plans={toPlain(plans)} />
        </div>
      </Scene>
    ),
    faq: (color) => (
      <Scene id="preguntas" color={color}>
        <div className={`${SCENE_WRAP} grid gap-x-16 gap-y-8 lg:grid-cols-2`}>
          <div className="lg:sticky lg:top-28 lg:self-start">
            <BigTitle>{copy('faq_title')}</BigTitle>
            <p className="mt-6 text-xl">¿Tu duda no está aquí? <Link href="/ayuda" className="font-bold underline underline-offset-4">Escríbenos desde Ayuda</Link>.</p>
          </div>
          <FaqAccordion items={questions} />
        </div>
      </Scene>
    ),
  };

  return (
    <>
      {featured ? (
        <>
          <PrizeOpening id={showsMore ? undefined : 'sorteos'} raffle={featured} color={openingColor} now={now} />
          <CloseUps photos={closeUps} colors={prizeColors} />
          <RaffleNumbers raffle={featured} color={numbersColor} />
          <HowItWorks copy={copy} />
        </>
      ) : (
        <HowItWorks copy={copy} opening />
      )}
      {shown.map((id, index) => <Fragment key={id}>{sections[id](colors[index])}</Fragment>)}

      <Scene color={colors[shown.length]} className="closing">
        <div className={SCENE_WRAP}>
          <BigTitle>{copy(featured?.draw_date ? 'closing_dated' : 'closing_title')}</BigTitle>
          <Link href="/registro" className="site-cta mt-10 inline-flex min-h-16 items-center justify-center rounded-full px-10 text-xl font-bold">{copy('closing_cta')}</Link>
        </div>
      </Scene>
    </>
  );
}
