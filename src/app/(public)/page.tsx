import Link from 'next/link';

import { FaqAccordion } from '../../components/home/faq-accordion';
import { PlansGrid } from '../../components/home/plans-grid';
import { TicketStory } from '../../components/home/ticket-story';
import { RaffleTicket } from '../../components/raffles/raffle-ticket';
import { FAQS } from '../../config/help';
import { prisma, toPlain } from '../../lib/db';
import { listPublicRaffles } from '../../lib/queries/public';
import { abbreviateName, formatDate, formatPrice, prizeCategory } from '../../lib/raffle/labels';

const CTA = 'site-cta inline-flex min-h-13 items-center justify-center rounded-full px-7 text-base font-bold';
const TEXT_LINK = 'inline-flex min-h-11 items-center font-bold underline underline-offset-4';
const WRAP = 'mx-auto w-full max-w-7xl px-4 sm:px-8';

const SCENES = [
  {
    title: 'Pagas por transferencia o QR',
    text: 'Ves el total exacto antes de pagar. Después subes la foto del comprobante desde tu celular.',
  },
  {
    title: 'Una persona revisa tu pago',
    text: 'Si todo está bien, tu boleto recibe su número único. Si algo no cuadra, te decimos el motivo para que lo corrijas.',
  },
  {
    title: 'El sistema sortea a la hora fijada',
    text: 'Nadie elige al ganador a mano. Al cerrar la venta publicamos la lista de boletos y su huella digital; el resultado sale de un cálculo que puedes repetir tú.',
  },
  {
    title: 'Aceptas el premio y te lo entregamos',
    text: 'Te avisamos en tu cuenta y por correo. Cuando aceptas, te contactamos para coordinar la entrega.',
  },
];

const DOUBTS = [
  { question: '¿Y si no se venden suficientes boletos?', answer: 'El sorteo se posterga una sola vez y tus boletos siguen valiendo. Si tampoco llega a la meta, se cancela y te devolvemos tu dinero.' },
  { question: '¿Y si el ganador no responde?', answer: 'Tiene un plazo para aceptar. Si se vence, el premio pasa a un suplente que salió en el mismo sorteo.' },
  { question: '¿Quién ve mis datos?', answer: 'Tu comprobante solo lo ve el equipo que revisa pagos. En los resultados aparece tu nombre abreviado y tu número de boleto.' },
];

export default async function HomePage() {
  const [raffles, plans, results] = await Promise.all([
    listPublicRaffles({}, 6),
    prisma.plans.findMany({ where: { is_active: true }, orderBy: { price: 'asc' } }),
    prisma.raffles.findMany({
      where: { status: { in: ['drawn', 'completed'] } },
      orderBy: { drawn_at: { sort: 'desc', nulls: 'last' } },
      take: 4,
      select: {
        id: true,
        title: true,
        drawn_at: true,
        winners: {
          where: { status: { not: 'forfeited' } },
          orderBy: { prize_position: 'asc' },
          take: 1,
          select: { raffle_entries: { select: { ticket_number: true } }, profiles: { select: { full_name: true } } },
        },
      },
    }),
  ]);

  const featured = raffles[0];
  const price = featured && featured.entry_mode !== 'subscribers_only' ? formatPrice(featured.ticket_price) : null;
  const headline = !featured ? 'El próximo sorteo está por salir' : price ? `${featured.title} por ${price} el boleto` : `${featured.title}, incluido en tu plan`;
  const PrizeIcon = prizeCategory(featured?.prize_category).icon;
  const [latest, ...older] = results.filter((raffle) => raffle.winners.length > 0);

  return (
    <>
      <TicketStory prizeIcon={<PrizeIcon />} ticket={{ imageUrl: featured?.image_url ?? null, title: featured?.title ?? 'Próximo sorteo', price, drawDate: featured?.draw_date ? formatDate(featured.draw_date) : null }}>
        <div className="story-panel">
          <h1 className={`[overflow-wrap:anywhere] ${headline.length > 48 ? 'text-[clamp(2.1rem,4.3vw,4rem)]' : 'text-[clamp(2.5rem,5.4vw,5rem)]'}`}>{headline}</h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed">
            Compras tu boleto, una persona verifica tu pago y el ganador sale de un cálculo que puedes comprobar desde tu celular.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-3">
            <Link href={featured ? `/sorteos/${featured.id}` : '/registro'} className={CTA}>{!featured ? 'Crear cuenta para enterarme' : price ? 'Comprar boleto' : 'Ver el sorteo'}</Link>
            {raffles.length > 1 && <Link href="#sorteos" className={TEXT_LINK}>Ver todos los sorteos</Link>}
          </div>
          {featured && (
            <p className="mt-8 text-sm font-medium">
              La venta cierra el {formatDate(featured.end_date)}. Solo para mayores de 18 años.
            </p>
          )}
        </div>
        {SCENES.map((scene, index) => (
          <div key={scene.title} id={index === 0 ? 'como-funciona' : undefined} className="story-panel scroll-mt-16">
            <h2 className="text-[clamp(2.2rem,5vw,4.9rem)]">{scene.title}</h2>
            <p className="mt-6 max-w-lg text-lg leading-relaxed lg:text-xl">{scene.text}</p>
          </div>
        ))}
      </TicketStory>

      <section id="sorteos" className={`${WRAP} scroll-mt-16 py-16 sm:py-24`}>
        <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <h2 className="text-4xl sm:text-6xl">Sorteos abiertos</h2>
          {raffles.length > 0 && <Link href="/sorteos" className={TEXT_LINK}>Buscar y filtrar</Link>}
        </div>
        {raffles.length > 0 ? (
          <div className="space-y-5">{raffles.map((raffle) => <RaffleTicket key={raffle.id} raffle={raffle} />)}</div>
        ) : (
          <p className="border-y border-[color:var(--border-strong)] py-8 text-lg">
            Ahora no hay sorteos en venta. <Link href="/registro" className="font-bold underline underline-offset-4">Crea tu cuenta</Link> y te avisamos cuando abra el próximo.
          </p>
        )}
      </section>

      <section id="transparencia" className="scroll-mt-16 bg-[#0d1b45] text-white">
        <div className={`${WRAP} grid gap-x-16 gap-y-14 py-16 sm:py-24 ${latest ? 'lg:grid-cols-2' : ''}`}>
          <div>
            <h2 className="text-4xl sm:text-6xl">No nos creas: haz la cuenta</h2>
            {latest ? (
              <>
                <p className="mt-10">Último boleto ganador</p>
                <p className="ticket-number text-[clamp(5.5rem,14vw,11rem)] leading-[0.85] text-[#ff7a1a]">{latest.winners[0].raffle_entries?.ticket_number}</p>
                <p className="mt-4 text-lg">{abbreviateName(latest.winners[0].profiles?.full_name)} ganó {latest.title}{latest.drawn_at ? ` el ${formatDate(latest.drawn_at)}` : ''}.</p>
                <Link href={`/resultados/${latest.id}`} className="mt-7 inline-flex min-h-13 items-center rounded-full bg-[#ff7a1a] px-7 font-bold text-[#0d1b45] hover:underline">Repetir el cálculo de este sorteo</Link>
              </>
            ) : (
              <p className="mt-6 max-w-2xl text-lg leading-relaxed">Cuando se realice el primer sorteo, aquí estará el boleto ganador con los datos para repetir el cálculo en tu navegador.</p>
            )}
          </div>
          <dl className={latest ? 'divide-y divide-white/25 border-y border-white/25 lg:self-end' : 'grid gap-x-12 border-t border-white/25 md:grid-cols-3'}>
            {DOUBTS.map((doubt) => (
              <div key={doubt.question} className="py-6">
                <dt className="text-xl font-bold">{doubt.question}</dt>
                <dd className="mt-2 leading-relaxed text-[#cddbff]">{doubt.answer}</dd>
              </div>
            ))}
          </dl>
          {older.length > 0 && (
            <div className="lg:col-span-2">
              <h3 className="text-xl font-bold">Resultados anteriores</h3>
              <ul className="mt-3 divide-y divide-white/25 border-y border-white/25">
                {older.map((raffle) => (
                  <li key={raffle.id}>
                    <Link href={`/resultados/${raffle.id}`} className="grid min-h-14 items-center gap-x-6 py-3 hover:underline sm:grid-cols-[9rem_minmax(0,1fr)_auto]">
                      <span className="ticket-number text-3xl text-[#ff7a1a]">{raffle.winners[0].raffle_entries?.ticket_number}</span>
                      <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{raffle.title}</span>
                      <span className="text-[#cddbff]">{abbreviateName(raffle.winners[0].profiles?.full_name)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {plans.length > 0 && (
        <section id="planes" className={`${WRAP} scroll-mt-16 py-16 sm:py-24`}>
          <div className="mb-10 grid gap-x-16 gap-y-4 lg:grid-cols-2 lg:items-end">
            <h2 className="text-4xl sm:text-6xl">Participa sin comprar cada boleto</h2>
            <p className="max-w-lg text-lg leading-relaxed text-[color:var(--muted-foreground)]">Con un plan entras solo a los sorteos para suscriptores. Lo pagas por período y no hay cobros automáticos: si no renuevas, simplemente termina.</p>
          </div>
          <PlansGrid plans={toPlain(plans)} />
        </section>
      )}

      <section id="preguntas" className="scroll-mt-16 bg-[color:var(--muted)]">
        <div className={`${WRAP} grid gap-x-16 gap-y-8 py-16 sm:py-24 lg:grid-cols-[0.8fr_1.2fr]`}>
          <div className="lg:sticky lg:top-28 lg:self-start">
            <h2 className="text-4xl sm:text-6xl">Antes de participar</h2>
            <p className="mt-5 text-lg">¿Tu duda no está aquí? <Link href="/ayuda" className="font-bold underline underline-offset-4">Escríbenos desde Ayuda</Link>.</p>
          </div>
          <FaqAccordion items={FAQS.slice(0, 6)} />
        </div>
      </section>

      <section className="bg-[#ff7a1a] text-[#0d1b45]">
        <div className={`${WRAP} flex flex-col gap-8 py-14 sm:py-20 lg:flex-row lg:items-end lg:justify-between`}>
          <h2 className="max-w-3xl text-4xl sm:text-6xl">{featured?.draw_date ? `Tu número puede estar en el sorteo del ${formatDate(featured.draw_date)}` : 'Entérate primero del próximo sorteo'}</h2>
          <Link href="/registro" className="inline-flex min-h-13 shrink-0 items-center justify-center rounded-full bg-[#0d1b45] px-8 font-bold text-white hover:underline">Crear cuenta gratis</Link>
        </div>
      </section>
    </>
  );
}
