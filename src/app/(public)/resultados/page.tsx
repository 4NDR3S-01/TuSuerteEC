import type { Metadata } from "next";
import Link from "next/link";

import { PageBand } from "../../../components/layout/page-band";
import { Badge } from "../../../components/ui/kit";
import { prisma } from "../../../lib/db";
import { PUBLIC_WINNER_STATUS, abbreviateName, formatDate } from "../../../lib/raffle/labels";

export const metadata: Metadata = {
  title: "Resultados de sorteos",
  description: "Historial de sorteos realizados en TuSuerte con ganadores y datos para verificar cada resultado.",
  alternates: { canonical: "/resultados" },
};

export default async function ResultsPage() {
  const raffles = await prisma.raffles.findMany({
    where: { status: { in: ["drawn", "completed"] } },
    orderBy: { drawn_at: "desc" },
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

  return (
    <>
      <PageBand color="night" title="Sorteos realizados" description="Cada resultado trae los datos publicados al cierre para que repitas el cálculo en tu navegador." />
      <div className="mx-auto w-full max-w-7xl px-4 pb-16 sm:px-8 sm:pb-24">
        {raffles.length === 0 ? (
          <div className="max-w-2xl py-12">
            <h2 className="text-3xl sm:text-4xl">Aún no se ha realizado ningún sorteo</h2>
            <p className="mt-4 text-lg text-[color:var(--muted-foreground)]">Cuando realicemos el primero, aquí estarán los ganadores y su verificación.</p>
            <Link href="/sorteos" className="mt-6 inline-flex min-h-13 items-center rounded-full bg-[color:var(--accent)] px-7 font-bold text-[#0d1b45] hover:underline">Ver sorteos abiertos</Link>
          </div>
        ) : (
          <ul className="divide-y divide-[color:var(--border-strong)]">
            {raffles.map((raffle) => (
              <li key={raffle.id} className="grid gap-x-12 gap-y-6 py-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                <div>
                  <h2 className="text-3xl [overflow-wrap:anywhere] sm:text-4xl">{raffle.title}</h2>
                  <p className="mt-3 text-[color:var(--muted-foreground)]">{raffle.prize_description}</p>
                  <p className="mt-3 text-sm">{raffle.drawn_at ? `Sorteado el ${formatDate(raffle.drawn_at)}` : "Sorteado"} entre {raffle._count.raffle_entries} {raffle._count.raffle_entries === 1 ? "boleto" : "boletos"}</p>
                  <Link href={`/resultados/${raffle.id}`} aria-label={`Repetir el cálculo de ${raffle.title}`} className="mt-4 inline-flex min-h-11 items-center font-bold underline underline-offset-4">Repetir el cálculo</Link>
                </div>
                <ul className="divide-y divide-[color:var(--border)] self-start rounded-2xl bg-[color:var(--muted)] px-5 sm:px-7">
                  {raffle.winners.map((winner) => {
                    const status = PUBLIC_WINNER_STATUS[winner.status] ?? PUBLIC_WINNER_STATUS.pending_contact;
                    return (
                      <li key={winner.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-5">
                        <span className="ticket-number text-5xl leading-none sm:text-6xl">{winner.raffle_entries?.ticket_number}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block whitespace-nowrap text-lg font-bold">{abbreviateName(winner.profiles?.full_name)}</span>
                          {raffle.winners.length > 1 && <span className="text-sm text-[color:var(--muted-foreground)]">{winner.prize_position}.º lugar</span>}
                        </span>
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
