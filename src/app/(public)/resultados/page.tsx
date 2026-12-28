import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { WinnerTicket } from "../../../components/raffles/winner-ticket";
import { BigTitle } from "../../../components/site/big-title";
import { SCENE_WRAP, Scene } from "../../../components/site/scene";
import { Badge } from "../../../components/ui/kit";
import { prisma } from "../../../lib/db";
import { PUBLIC_WINNER_STATUS, abbreviateName, formatDate } from "../../../lib/raffle/labels";

export const metadata: Metadata = {
  title: "Resultados de sorteos",
  description: "Historial de sorteos realizados en TuSuerte con ganadores y datos para verificar cada resultado.",
  alternates: { canonical: "/resultados" },
};

function loadResults() {
  return prisma.raffles.findMany({
    where: { status: { in: ["drawn", "completed"] } },
    orderBy: { drawn_at: { sort: "desc", nulls: "last" } },
    take: 60,
    select: {
      id: true,
      title: true,
      prize_description: true,
      drawn_at: true,
      _count: { select: { raffle_entries: true } },
      winners: {
        where: { status: { not: "forfeited" } },
        orderBy: { prize_position: "asc" },
        select: { id: true, status: true, prize_position: true, raffle_entries: { select: { ticket_number: true } }, profiles: { select: { full_name: true } } },
      },
    },
  });
}

type Result = Awaited<ReturnType<typeof loadResults>>[number];

export default async function ResultsPage() {
  const [latest, ...previous] = await loadResults();

  return (
    <>
      <Scene color="orange" className="results-opening">
        <div className={SCENE_WRAP}>
          <BigTitle as="h1">Sorteos realizados</BigTitle>
          {latest ? (
            <>
              <p className="mt-4 max-w-2xl text-lg leading-relaxed">Cada resultado trae los datos publicados al cierre para que repitas el cálculo en tu navegador.</p>
              <Latest raffle={latest} />
            </>
          ) : (
            <div className="mt-10 max-w-3xl">
              <h2 className="text-3xl sm:text-5xl">Aún no se ha realizado ningún sorteo</h2>
              <p className="mt-5 text-xl leading-relaxed">Cuando realicemos el primero, aquí estarán los ganadores y su verificación.</p>
              <Link href="/sorteos" className="site-cta mt-8 inline-flex min-h-16 items-center rounded-full px-10 text-xl font-bold">Ver sorteos abiertos</Link>
            </div>
          )}
        </div>
      </Scene>

      {previous.length > 0 && (
        <Scene color="paper">
          <div className={SCENE_WRAP}>
            <BigTitle className="results-title">Resultados anteriores</BigTitle>
            <ul className="results-list">
              {previous.map((raffle) => <li key={raffle.id} data-reveal="rise"><Previous raffle={raffle} /></li>)}
            </ul>
          </div>
        </Scene>
      )}
    </>
  );
}

/** El último sorteo: sus boletos ganadores abren la página */
function Latest({ raffle }: { raffle: Result }) {
  const single = raffle.winners.length <= 1;
  return (
    <article className="results-latest">
      <div>
        <h2>{raffle.title}</h2>
        <Facts raffle={raffle} />
      </div>
      <Link href={`/resultados/${raffle.id}`} aria-label={`Repetir el cálculo de ${raffle.title}`} className="site-cta inline-flex min-h-13 items-center rounded-full px-7 font-bold">Repetir el cálculo</Link>
      <ul className="winner-tickets" data-single={single ? "" : undefined}>
        {raffle.winners.map((winner) => (
          <li key={winner.id}>
            <WinnerTicket ticket={winner.raffle_entries?.ticket_number ?? null} name={abbreviateName(winner.profiles.full_name)} label={single ? undefined : `${winner.prize_position}.º lugar`}>
              <WinnerStatus status={winner.status} />
            </WinnerTicket>
          </li>
        ))}
        {raffle.winners.length === 0 && <li><WinnerTicket ticket={null} name="No quedaron boletos para un suplente" /></li>}
      </ul>
    </article>
  );
}

function Previous({ raffle }: { raffle: Result }) {
  return (
    <article className="results-row">
      <div>
        <h3>{raffle.title}</h3>
        <Facts raffle={raffle} />
        <Link href={`/resultados/${raffle.id}`} aria-label={`Repetir el cálculo de ${raffle.title}`} className="mt-3 inline-flex min-h-11 items-center text-lg font-bold underline underline-offset-4">Repetir el cálculo</Link>
      </div>
      <ul data-single={raffle.winners.length <= 1 ? "" : undefined}>
        {raffle.winners.map((winner) => {
          const ticket = winner.raffle_entries?.ticket_number ?? "Desierto";
          return (
            <li key={winner.id}>
              <p className="ticket-number" style={{ "--length": ticket.length } as CSSProperties}>{ticket}</p>
              <p className="results-winner">
                {raffle.winners.length > 1 && <span>{winner.prize_position}.º lugar</span>}
                <strong>{abbreviateName(winner.profiles.full_name)}</strong>
                <WinnerStatus status={winner.status} />
              </p>
            </li>
          );
        })}
        {raffle.winners.length === 0 && <li><p className="ticket-number" style={{ "--length": 8 } as CSSProperties}>Desierto</p><p className="results-winner">No quedaron boletos para un suplente</p></li>}
      </ul>
    </article>
  );
}

function Facts({ raffle }: { raffle: Result }) {
  const tickets = raffle._count.raffle_entries;
  return (
    <>
      <p className="mt-2 text-lg">{raffle.prize_description}</p>
      <p className="mt-1">{raffle.drawn_at ? `Sorteado el ${formatDate(raffle.drawn_at)}` : "Sorteado"} entre {tickets} {tickets === 1 ? "boleto" : "boletos"}</p>
    </>
  );
}

function WinnerStatus({ status }: { status: string }) {
  const { tone, label } = PUBLIC_WINNER_STATUS[status] ?? PUBLIC_WINNER_STATUS.pending_contact;
  return <Badge tone={tone}>{label}</Badge>;
}
