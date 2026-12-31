import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";

import { WinnerTicket } from "../../../components/raffles/winner-ticket";
import { BigTitle } from "../../../components/site/big-title";
import { SCENE_WRAP, Scene } from "../../../components/site/scene";
import { Badge } from "../../../components/ui/kit";
import { prisma } from "../../../lib/db";
import { vacantPlaces } from "../../../lib/raffle/live";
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
      total_winners: true,
      _count: { select: { raffle_entries: { where: { excluded_at: null } } } },
      winners: {
        orderBy: { prize_position: "asc" },
        select: { id: true, status: true, prize_position: true, raffle_entries: { select: { ticket_number: true } }, profiles: { select: { full_name: true } } },
      },
    },
  });
}

type Result = Awaited<ReturnType<typeof loadResults>>[number];

/** Cada puesto con su ganador actual, o ninguno si quedó desierto. Quien lo perdió solo sale en el detalle. */
function byPlace({ winners, total_winners }: Result) {
  // Con menos boletos que premios hay puestos sin ninguna fila de ganador: también se dicen
  const taken = winners.map((winner) => winner.prize_position);
  const places = Array.from(new Set([...taken, ...vacantPlaces(total_winners, taken)])).sort((a, b) => a - b);
  return places.map((place) => {
    const winner = winners.find((candidate) => candidate.prize_position === place && candidate.status !== "forfeited");
    return {
      place,
      label: places.length > 1 ? `${place}.º lugar` : undefined,
      ticket: winner?.raffle_entries?.ticket_number ?? null,
      name: winner ? abbreviateName(winner.profiles.full_name) : "No quedaron boletos para un suplente",
      status: winner?.status,
    };
  });
}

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
  const places = byPlace(raffle);
  return (
    <article className="results-latest">
      <div>
        <h2>{raffle.title}</h2>
        <Facts raffle={raffle} />
      </div>
      <Link href={`/resultados/${raffle.id}`} aria-label={`Repetir el cálculo de ${raffle.title}`} className="site-cta inline-flex min-h-13 items-center rounded-full px-7 font-bold">Repetir el cálculo</Link>
      <ul className="winner-tickets" data-single={places.length === 1 ? "" : undefined}>
        {places.map(({ place, label, ticket, name, status }) => (
          <li key={place}>
            <WinnerTicket ticket={ticket} name={name} label={label}>
              {status && <WinnerStatus status={status} />}
            </WinnerTicket>
          </li>
        ))}
      </ul>
    </article>
  );
}

function Previous({ raffle }: { raffle: Result }) {
  const places = byPlace(raffle);
  return (
    <article className="results-row">
      <div>
        <h3>{raffle.title}</h3>
        <Facts raffle={raffle} />
        <Link href={`/resultados/${raffle.id}`} aria-label={`Repetir el cálculo de ${raffle.title}`} className="mt-3 inline-flex min-h-11 items-center text-lg font-bold underline underline-offset-4">Repetir el cálculo</Link>
      </div>
      <ul data-single={places.length === 1 ? "" : undefined}>
        {places.map(({ place, label, ticket, name, status }) => {
          const text = ticket ?? "Desierto";
          return (
            <li key={place}>
              <p className="ticket-number" style={{ "--length": text.length } as CSSProperties}>{text}</p>
              <p className="results-winner">
                {label && <span>{label}</span>}
                <strong>{name}</strong>
                {status && <WinnerStatus status={status} />}
              </p>
            </li>
          );
        })}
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
