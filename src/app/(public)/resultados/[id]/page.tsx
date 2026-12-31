import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { DrawVerifier } from "../../../../components/raffles/draw-verifier";
import { WinnerTicket } from "../../../../components/raffles/winner-ticket";
import { BigTitle } from "../../../../components/site/big-title";
import { SCENE_WRAP, Scene } from "../../../../components/site/scene";
import { Badge } from "../../../../components/ui/kit";
import { prisma, toPlain } from "../../../../lib/db";
import { plural } from "../../../../lib/format";
import { LEGACY_DRAW_ALGORITHM, isVerifiable } from "../../../../lib/raffle/draw-algorithm";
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
          skipped_tickets: true,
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

type Result = NonNullable<Awaited<ReturnType<typeof loadResult>>>;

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
  const drawn = raffle.status !== "closed";
  const byDrawOrder = [...raffle.winners].sort((a, b) => (a.draw_order ?? 0) - (b.draw_order ?? 0));
  const { draw_seed: seed, draw_commitment: commitment, entries_hash: entriesHash } = raffle;
  // Los sorteos de la versión anterior no publicaron con qué repetir el cálculo
  const legacy = drawn && !(seed && commitment && entriesHash && isVerifiable(raffle.draw_algorithm));

  return (
    <>
      <Scene color={drawn ? "gold" : "night"} className="result-opening">
        <div className={SCENE_WRAP}>
          <Link href="/resultados" className="inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline">
            <ArrowLeft className="size-4" aria-hidden /> Todos los resultados
          </Link>
          <BigTitle as="h1">{raffle.title}</BigTitle>
          <p className="mt-3 text-lg">{raffle.prize_description}</p>
          {drawn ? <Winners winners={raffle.winners} /> : <Waiting raffle={raffle} />}
        </div>
      </Scene>

      <Scene color="paper">
        <div className={SCENE_WRAP}>
          {legacy ? (
            <>
              <BigTitle className="result-title">Datos del sorteo</BigTitle>
              <p className="mt-6 max-w-2xl text-xl leading-relaxed">Este sorteo se realizó con una versión anterior del sistema que no publicaba compromiso previo; no admite verificación automática.</p>
              <dl className="draw-data mt-8 max-w-2xl">
                <Data label="Modalidad">{ENTRY_MODES[raffle.entry_mode]?.label ?? raffle.entry_mode}</Data>
                <Data label="Cierre de participación">{formatDateTime(raffle.closed_at)}</Data>
                <Data label="Fecha de ejecución">{formatDateTime(raffle.drawn_at)}</Data>
              </dl>
            </>
          ) : (
            <>
              <BigTitle className="result-title">{drawn ? "Así salió el resultado" : "Así saldrá el resultado"}</BigTitle>
              <ol className="draw-steps">
                <Step title="Cierre">
                  <p>La lista de boletos quedó fija y se publicó su huella. Si cambiara un solo boleto, la huella sería otra.</p>
                  <dl className="draw-data">
                    <Data label="Modalidad">{ENTRY_MODES[raffle.entry_mode]?.label ?? raffle.entry_mode}</Data>
                    <Data label="Cierre de participación">{formatDateTime(raffle.closed_at)}</Data>
                    <Data label="Boletos participantes">{tickets.length}</Data>
                    <Data label="Huella de la lista de boletos (SHA-256)" code>{entriesHash ?? "—"}</Data>
                  </dl>
                  <details>
                    <summary>{tickets.length === 1 ? "Ver el boleto participante" : `Ver los ${plural(tickets.length, "boleto")} participantes`}</summary>
                    <p className="draw-list" tabIndex={0} role="group" aria-label="Boletos participantes">{tickets.join("  ")}</p>
                  </details>
                </Step>
                <Step title="Semilla">
                  <p>Es un dato secreto que se genera al azar al cerrar. Su huella se publica en ese momento y la semilla se revela al sortear: así puedes comprobar que no cambió.</p>
                  <dl className="draw-data">
                    <Data label="Compromiso (SHA-256 de la semilla, publicado al cierre)" code>{commitment ?? "—"}</Data>
                    <Data label="Semilla revelada" code={drawn}>{drawn ? seed : "Se revela al ejecutar el sorteo"}</Data>
                  </dl>
                </Step>
                <Step title="Cálculo">
                  <p>La semilla y la huella de la lista producen siempre los mismos boletos. Por eso cualquiera puede repetir el cálculo.</p>
                  <dl className="draw-data">
                    <Data label="Fecha de ejecución">{drawn ? formatDateTime(raffle.drawn_at) : "Pendiente"}</Data>
                    <Data label="Algoritmo">{raffle.draw_algorithm ?? "—"}</Data>
                  </dl>
                  <details>
                    <summary>Cómo funciona el algoritmo</summary>
                    <ol className="draw-method">
                      <li>Al cerrar, el sistema genera una semilla aleatoria de 256 bits y publica su huella SHA-256 (el compromiso). Así cualquiera puede comprobar que no se cambió después de publicarla.</li>
                      <li>También publica la huella de la lista de boletos participantes, ordenada y separada por saltos de línea.</li>
                      <li>Al sortear, para cada puesto se calcula SHA-256(&quot;semilla:huella:puesto:intento&quot;). Los primeros 4 bytes forman un número; si cae en el rango sin sesgo, el ganador es el boleto en la posición (número mod boletos restantes).</li>
                      <li>El boleto elegido sale de la lista y se repite para el siguiente puesto.</li>
                      <li>
                        Si un ganador no acepta a tiempo, renuncia o es descalificado, el puesto pasa al boleto que el mismo cálculo elige a continuación.
                        {raffle.draw_algorithm !== LEGACY_DRAW_ALGORITHM && " Se saltan los demás boletos de quien perdió ese puesto y se publica cuáles fueron; siguen disponibles para otros puestos."}
                      </li>
                    </ol>
                  </details>
                </Step>
                <Step title={raffle.total_winners === 1 ? "Ganador" : "Ganadores"}>
                  {drawn ? (
                    <>
                      <p>Estos son los boletos en el orden en que los eligió el cálculo.</p>
                      <ol className="draw-order">
                        {byDrawOrder.map((winner) => (
                          <li key={winner.id}>
                            <span>{winner.draw_order ?? winner.prize_position}.º</span>
                            <span className="ticket-number">{winner.raffle_entries?.ticket_number}</span>
                            <span>{winner.status === "forfeited" ? "Perdió el puesto" : raffle.total_winners === 1 ? "Ganador" : `${winner.prize_position}.º lugar`}</span>
                            {winner.skipped_tickets.length > 0 && (
                              <span className="draw-skipped">Se {winner.skipped_tickets.length === 1 ? "saltó el boleto" : "saltaron los boletos"} {winner.skipped_tickets.join(", ")}: {winner.skipped_tickets.length === 1 ? "es" : "son"} de alguien que ya perdió este puesto.</span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </>
                  ) : (
                    <p>Pendiente. Aquí estará {raffle.total_winners === 1 ? "el boleto ganador" : `cada uno de los ${raffle.total_winners} boletos ganadores`}.</p>
                  )}
                </Step>
              </ol>
            </>
          )}
        </div>
      </Scene>

      {drawn && !legacy && (
        <Scene color="orange" id="comprobar">
          <div className={SCENE_WRAP}>
            <BigTitle className="result-title">Compruébalo tú mismo</BigTitle>
            <p className="mt-6 mb-8 max-w-2xl text-xl leading-relaxed">
              Tu navegador repetirá el cálculo con la semilla y la lista de boletos publicadas. No se envía nada a nuestros servidores.
            </p>
            <DrawVerifier
              seed={seed!}
              commitment={commitment!}
              entriesHash={entriesHash!}
              tickets={tickets}
              winningTickets={byDrawOrder.map((winner) => winner.raffle_entries?.ticket_number ?? "")}
              drawOrders={byDrawOrder.map((winner) => winner.draw_order ?? winner.prize_position ?? 0)}
              algorithm={raffle.draw_algorithm!}
              skippedTickets={byDrawOrder.flatMap((winner) => winner.skipped_tickets)}
              raffleTitle={raffle.title}
            />
          </div>
        </Scene>
      )}
    </>
  );
}

/** Un puesto puede haber pasado por varios boletos: el actual y los que lo perdieron */
function Winners({ winners }: { winners: Result["winners"] }) {
  const positions = Array.from(new Set(winners.map((winner) => winner.prize_position)));
  const standing = winners.filter((winner) => winner.status !== "forfeited").length;
  return (
    <section className="mt-8">
      <h2 className="live-lead">{standing === 0 ? "Resultado" : standing === 1 ? "Boleto ganador" : "Boletos ganadores"}</h2>
      <ul className="winner-tickets" data-single={positions.length === 1 ? "" : undefined}>
        {positions.map((position) => {
          const history = winners.filter((winner) => winner.prize_position === position);
          const current = history.find((winner) => winner.status !== "forfeited");
          const status = current && (PUBLIC_WINNER_STATUS[current.status] ?? PUBLIC_WINNER_STATUS.pending_contact);
          return (
            <li key={position}>
              <WinnerTicket
                ticket={current?.raffle_entries?.ticket_number ?? null}
                name={current ? abbreviateName(current.profiles.full_name) : "No quedaron boletos para un suplente"}
                label={positions.length > 1 ? `${position}.º lugar` : undefined}
              >
                {status && <Badge tone={status.tone}>{status.label}</Badge>}
              </WinnerTicket>
              {history.filter((winner) => winner.status === "forfeited").map((winner) => (
                <p key={winner.id} className="winner-before">
                  Antes: boleto {winner.raffle_entries?.ticket_number}. {FORFEIT_REASONS[winner.forfeit_reason ?? ""] ?? "Perdió el puesto"} ({formatDateTime(winner.forfeited_at)})
                </p>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Cerrado y sin sortear: qué falta y dónde verlo */
function Waiting({ raffle }: { raffle: Result }) {
  const { key, label } = publicState(toPlain(raffle), new Date());
  const [headline, detail] =
    key === "paused"
      ? [label, "Estamos revisando este sorteo antes de continuar."]
      : key === "pending_result"
        ? [label, "La fecha ya pasó y el resultado todavía no está publicado. Aparecerá en esta página."]
        : [`Se sortea el ${formatDateTime(raffle.draw_date)}`, "El sorteo aún no se realiza."];
  return (
    <div className="result-waiting">
      <h2>{headline}</h2>
      <p className="mt-5 max-w-2xl text-xl leading-relaxed">{detail} Ya puedes ver el compromiso de la semilla y la lista de boletos que participan.</p>
      <Link href={`/sorteos/${raffle.id}/en-vivo`} className="site-cta mt-8 inline-flex min-h-13 items-center rounded-full px-7 font-bold">Seguir el sorteo en vivo</Link>
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li data-reveal="rise">
      <h3>{title}</h3>
      <div>{children}</div>
    </li>
  );
}

function Data({ label, code = false, children }: { label: string; code?: boolean; children: ReactNode }) {
  return (
    <div data-code={code ? "" : undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
