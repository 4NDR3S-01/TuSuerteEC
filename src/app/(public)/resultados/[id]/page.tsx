import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageBand } from "../../../../components/layout/page-band";
import { DrawVerifier } from "../../../../components/raffles/draw-verifier";
import { Badge, Notice } from "../../../../components/ui/kit";
import { prisma, toPlain } from "../../../../lib/db";
import { publicState } from "../../../../lib/raffle/public-state";
import { eligibleEntriesWhere } from "../../../../lib/raffle/raffle-algorithm";
import { ENTRY_MODES, FORFEIT_REASONS, PUBLIC_WINNER_STATUS, abbreviateName, formatDateTime } from "../../../../lib/raffle/labels";

type PageProps = { params: Promise<{ id: string }> };

async function loadResult(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return prisma.raffles.findFirst({
    where: { id, status: { in: ["closed", "drawn", "completed"] } },
    select: {
      id: true,
      title: true,
      prize_description: true,
      status: true,
      entry_mode: true,
      total_winners: true,
      draw_seed: true,
      draw_commitment: true,
      entries_hash: true,
      draw_algorithm: true,
      closed_at: true,
      drawn_at: true,
      draw_date: true,
      start_date: true,
      end_date: true,
      automation_paused_at: true,
      winners: {
        orderBy: [{ prize_position: "asc" }, { draw_order: "asc" }],
        select: {
          id: true,
          prize_position: true,
          draw_order: true,
          forfeit_reason: true,
          forfeited_at: true,
          status: true,
          delivered_at: true,
          raffle_entries: { select: { ticket_number: true } },
          profiles: { select: { full_name: true } },
        },
      },
    },
  });
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const raffle = await loadResult((await params).id);
  return raffle
    ? { title: `Resultado: ${raffle.title}`, description: `Ganadores y verificación del sorteo ${raffle.title}.` }
    : { title: "Resultado no encontrado" };
}

export default async function RaffleResultPage({ params }: PageProps) {
  const raffle = await loadResult((await params).id);
  if (!raffle) notFound();

  const entries = await prisma.raffle_entries.findMany({
    where: eligibleEntriesWhere(raffle.id),
    select: { ticket_number: true },
    orderBy: { ticket_number: "asc" },
  });
  const tickets = entries.map((entry) => entry.ticket_number);
  const drawn = raffle.status !== "closed" && raffle.draw_seed;
  const pendingResult = publicState(toPlain(raffle), new Date()).key === "pending_result";
  // Un puesto puede haber pasado por varios boletos: el actual y los que lo perdieron
  const positions = Array.from(new Set(raffle.winners.map((winner) => winner.prize_position))).map((position) => {
    const history = raffle.winners.filter((winner) => winner.prize_position === position);
    return { position, current: history.find((winner) => winner.status !== "forfeited"), previous: history.filter((winner) => winner.status === "forfeited") };
  });
  const byDrawOrder = [...raffle.winners].sort((a, b) => (a.draw_order ?? 0) - (b.draw_order ?? 0));
  const legacy = drawn && raffle.draw_algorithm !== "sha256-v1";

  return (
    <>
      <PageBand color="night" title={raffle.title} description={raffle.prize_description} back={{ href: "/resultados", label: "Todos los resultados" }}>
        {drawn ? (
          <section aria-label="Ganadores" className="mt-8">
            <ul className="divide-y divide-white/25 border-y border-white/25">
              {positions.map(({ position, current, previous }) => {
                const status = current ? (PUBLIC_WINNER_STATUS[current.status] ?? PUBLIC_WINNER_STATUS.pending_contact) : null;
                return (
                  <li key={position} className="grid items-center gap-x-8 gap-y-3 py-6 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                    <span className={`ticket-number leading-[0.85] text-[#ff7a1a] ${positions.length === 1 ? "text-[clamp(5rem,14vw,10rem)]" : "text-6xl sm:text-7xl"}`}>{current ? current.raffle_entries?.ticket_number : "Desierto"}</span>
                    <div>
                      <p className="text-xl font-bold sm:text-2xl">{current ? abbreviateName(current.profiles?.full_name) : "No quedaron boletos para un suplente"}</p>
                      <p className="text-[#cddbff]">{positions.length > 1 ? `${position}.º lugar` : "Boleto ganador"}</p>
                      {previous.length > 0 && (
                        <ul className="mt-3 space-y-1 text-sm text-[#cddbff]">
                          {previous.map((winner) => (
                            <li key={winner.id}>
                              Antes: boleto {winner.raffle_entries?.ticket_number}. {FORFEIT_REASONS[winner.forfeit_reason ?? ""] ?? "Perdió el puesto"} ({formatDateTime(winner.forfeited_at)})
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    {status && <Badge tone={status.tone} className="justify-self-start">{status.label}</Badge>}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <p className="mt-8 max-w-2xl border-t border-white/25 pt-6 text-lg">
            {pendingResult
              ? "La fecha ya pasó y el resultado todavía no está publicado. Te avisaremos aquí mismo."
              : `El sorteo aún no se realiza. Está programado para el ${formatDateTime(raffle.draw_date)}.`}{" "}
            Ya puedes ver el compromiso de la semilla y la lista de boletos que participan.
          </p>
        )}
      </PageBand>

      <div className="mx-auto grid w-full max-w-7xl gap-x-14 gap-y-10 px-4 py-12 sm:px-8 sm:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-6">
        {drawn && !legacy && raffle.draw_commitment && raffle.entries_hash && (
          <div className="space-y-5 rounded-3xl bg-[color:var(--muted)] p-6 sm:p-8">
            <div>
              <h2 className="text-3xl">Compruébalo tú mismo</h2>
              <p className="mt-3 text-[color:var(--muted-foreground)]">
                Tu navegador repetirá el cálculo con la semilla y la lista de boletos publicadas. No se envía nada a nuestros servidores.
              </p>
            </div>
            <DrawVerifier
              seed={raffle.draw_seed!}
              commitment={raffle.draw_commitment}
              entriesHash={raffle.entries_hash}
              tickets={tickets}
              winningTickets={byDrawOrder.map((winner) => winner.raffle_entries?.ticket_number ?? "")}
              drawOrders={byDrawOrder.map((winner) => winner.draw_order ?? winner.prize_position ?? 0)}
              raffleTitle={raffle.title}
            />
          </div>
        )}
        {legacy && (
          <Notice tone="warning">Este sorteo se realizó con una versión anterior del sistema que no publicaba compromiso previo; no admite verificación automática.</Notice>
        )}

        <details className="rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-5">
          <summary className="cursor-pointer font-semibold">Cómo funciona el algoritmo</summary>
          <ol className="prose-legal mt-4 space-y-2">
            <li>Al cerrar, el sistema genera una semilla aleatoria de 256 bits y publica su huella SHA-256 (el compromiso). Así cualquiera puede comprobar que no se cambió después de publicarla.</li>
            <li>También publica la huella de la lista de boletos participantes, ordenada y separada por saltos de línea.</li>
            <li>Al sortear, para cada puesto se calcula SHA-256(&quot;semilla:huella:puesto:intento&quot;). Los primeros 4 bytes forman un número; si cae en el rango sin sesgo, el ganador es el boleto en la posición (número mod boletos restantes).</li>
            <li>El boleto elegido sale de la lista y se repite para el siguiente puesto.</li>
            <li>Si un ganador no acepta a tiempo, renuncia o es descalificado, el puesto pasa al boleto que el mismo cálculo elige a continuación. Solo se omiten las cuentas suspendidas.</li>
          </ol>
        </details>

        <details className="rounded-2xl border border-[color:var(--border)] bg-[color:var(--card)] p-5">
          <summary className="cursor-pointer font-semibold">Ver los {tickets.length} boletos participantes</summary>
          <p className="mt-4 max-h-72 overflow-y-auto break-words font-mono text-xs leading-6 text-[color:var(--muted-foreground)]">{tickets.join("  ")}</p>
        </details>
        </div>

        <section aria-labelledby="datos" className="lg:order-first">
          <h2 id="datos" className="text-3xl sm:text-4xl">Datos de verificación</h2>
        <div className="mt-5 divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
          {[
            ["Modalidad", ENTRY_MODES[raffle.entry_mode]?.label ?? raffle.entry_mode],
            ["Cierre de participación", formatDateTime(raffle.closed_at)],
            ["Fecha de ejecución", drawn ? formatDateTime(raffle.drawn_at) : "Pendiente"],
            ["Boletos participantes", String(tickets.length)],
            ["Algoritmo", raffle.draw_algorithm ?? "—"],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-2 py-4">
              <span className="text-[color:var(--muted-foreground)]">{label}</span>
              <span className="font-semibold">{value}</span>
            </div>
          ))}
          <div className="space-y-1 py-4">
            <p className="text-[color:var(--muted-foreground)]">Compromiso (SHA-256 de la semilla, publicado al cierre)</p>
            <p className="break-all font-mono text-xs">{raffle.draw_commitment ?? "—"}</p>
          </div>
          <div className="space-y-1 py-4">
            <p className="text-[color:var(--muted-foreground)]">Huella de la lista de boletos (SHA-256)</p>
            <p className="break-all font-mono text-xs">{raffle.entries_hash ?? "—"}</p>
          </div>
          <div className="space-y-1 py-4">
            <p className="text-[color:var(--muted-foreground)]">Semilla revelada</p>
            <p className="break-all font-mono text-xs">{drawn ? raffle.draw_seed : "Se revela al ejecutar el sorteo"}</p>
          </div>
        </div>
        </section>
      </div>
    </>
  );
}
