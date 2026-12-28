import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Info, ShieldCheck } from "lucide-react";

import { PageBand } from "../../../../components/layout/page-band";
import { FavoriteButton } from "../../../../components/raffles/favorite-button";
import { GoalProgress } from "../../../../components/raffles/goal-progress";
import { RaffleFacts } from "../../../../components/raffles/raffle-facts";
import { RaffleStateNotice } from "../../../../components/raffles/raffle-state-notice";
import { ShareButtons } from "../../../../components/raffles/share-buttons";
import { Badge, ButtonLink, Notice } from "../../../../components/ui/kit";
import { SITE } from "../../../../config/site";
import { getCurrentUser } from "../../../../lib/auth/get-user";
import { prisma } from "../../../../lib/db";
import { ENTRY_MODES, formatDateTime, formatPrice, prizeCategory } from "../../../../lib/raffle/labels";
import { publicState } from "../../../../lib/raffle/public-state";
import { getPublicRaffle } from "../../../../lib/queries/public";

type PageProps = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const raffle = await getPublicRaffle((await params).id);
  if (!raffle) return { title: "Sorteo no encontrado" };
  return {
    title: raffle.title,
    description: raffle.draw_date && new Date(raffle.draw_date) > new Date() ? `${raffle.prize_description}. Sorteo el ${formatDateTime(raffle.draw_date)}.` : raffle.prize_description,
    alternates: { canonical: `/sorteos/${raffle.id}` },
    openGraph: {
      title: raffle.title,
      description: raffle.prize_description,
      images: raffle.image_url ? [{ url: raffle.image_url }] : undefined,
    },
  };
}

export default async function PublicRaffleDetailPage({ params }: PageProps) {
  const { id } = await params;
  const [raffle, user] = await Promise.all([getPublicRaffle(id), getCurrentUser()]);
  if (!raffle) notFound();

  const favorite = user
    ? Boolean(await prisma.raffle_favorites.findUnique({ where: { user_id_raffle_id: { user_id: user.id, raffle_id: raffle.id } } }))
    : false;

  const category = prizeCategory(raffle.prize_category);
  const state = publicState(raffle, new Date());
  const isOpen = state.key === "open";
  const drawn = state.key === "drawn" || state.key === "completed";
  const byPlan = raffle.entry_mode === "subscribers_only";
  const participateHref = `/app/sorteos/${raffle.id}`;
  const shareUrl = `${SITE.url}/sorteos/${raffle.id}`;

  return (
    <>
      <PageBand title={raffle.title} description={raffle.prize_description} back={{ href: "/sorteos", label: "Todos los sorteos" }} overlap />

      <div className="mx-auto grid w-full max-w-7xl gap-x-12 gap-y-10 px-4 pb-16 sm:px-8 sm:pb-24 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
        <div className="-mt-24 overflow-hidden rounded-3xl border border-[color:var(--border)] bg-[color:var(--card)] sm:-mt-28">
          {raffle.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={raffle.image_url} alt={`Premio: ${raffle.prize_description}`} className="aspect-[16/10] w-full object-cover" />
          ) : (
            <div className="flex aspect-[16/10] flex-col items-center justify-center gap-5">
              <category.icon className="size-32 sm:size-44" strokeWidth={0.9} aria-hidden />
              <p className="px-6 text-center font-semibold">{category.label}</p>
            </div>
          )}
        </div>

        <aside className="lg:-mt-28 lg:row-span-2 lg:row-start-1 lg:col-start-2">
          <div className="space-y-6 rounded-3xl border-2 border-[color:var(--foreground)] bg-[color:var(--card)] p-6 sm:p-8 lg:sticky lg:top-24">
            <div className="flex items-end justify-between gap-4">
              <p>
                <span className="block text-sm text-[color:var(--muted-foreground)]">{byPlan ? "Participas con" : "Cada boleto"}</span>
                <span className="ticket-number block text-6xl leading-none">{byPlan ? "Tu plan" : formatPrice(raffle.ticket_price)}</span>
              </p>
              <Badge tone={state.tone}>{state.label}</Badge>
            </div>
            {state.key !== "pending_result" && state.key !== "canceled" && (
              <p className="border-t-2 border-dashed border-[color:var(--border-strong)] pt-5">
                {drawn ? "Se sorteó el" : "Se sortea el"} <strong>{formatDateTime(raffle.draw_date)}</strong>{raffle.total_winners > 1 && <> entre {raffle.total_winners} ganadores</>}
              </p>
            )}

            <GoalProgress percent={raffle.goal_percent} rule={{ postponeDays: raffle.postpone_days, postponed: raffle.postponed_count > 0 }} />

            {isOpen ? (
              byPlan ? (
                <div className="space-y-3">
                  <Notice tone="info" icon={Info}>En este sorteo participan automáticamente las personas con un plan activo.</Notice>
                  <ButtonLink href="/app/planes" size="lg" block>Ver planes</ButtonLink>
                </div>
              ) : (
                <div className="space-y-3">
                  <ButtonLink href={participateHref} size="lg" block>
                    Comprar boletos
                  </ButtonLink>
                  <p className="text-center text-sm text-[color:var(--muted-foreground)]">
                    {user ? "Elige la cantidad de boletos y verás el total antes de pagar." : "Te pediremos iniciar sesión o crear una cuenta gratis."}
                  </p>
                </div>
              )
            ) : drawn ? (
              <ButtonLink href={`/resultados/${raffle.id}`} size="lg" block>
                Ver resultados y verificar
              </ButtonLink>
            ) : (
              <div className="space-y-3">
                <RaffleStateNotice raffle={raffle} />
                {["verifying", "closed"].includes(raffle.status) && (
                  <ButtonLink href={`/sorteos/${raffle.id}/en-vivo`} size="lg" block>
                    Seguir el sorteo en vivo
                  </ButtonLink>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-[color:var(--border)] pt-5">
              <p className="text-sm font-semibold">Comparte este sorteo</p>
              {isOpen && <FavoriteButton raffleId={raffle.id} initialFavorite={favorite} isAuthenticated={Boolean(user)} />}
            </div>
            <ShareButtons url={shareUrl} title={raffle.title} />

            <p className="flex items-start gap-2 text-sm text-[color:var(--muted-foreground)]">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[color:var(--success)]" aria-hidden />
              Paga solo con los datos que te mostramos dentro de tu cuenta. Nunca te pediremos pagos por mensajes privados.
            </p>
          </div>
        </aside>

        <div className="space-y-12">
          {raffle.description && (
            <section>
              <h2 className="text-3xl sm:text-4xl">Sobre este sorteo</h2>
              <p className="mt-4 max-w-[68ch] text-lg leading-relaxed whitespace-pre-line text-[color:var(--muted-foreground)]">{raffle.description}</p>
            </section>
          )}

          <section>
            <h2 className="text-3xl sm:text-4xl">Condiciones</h2>
            <div className="mt-5"><RaffleFacts raffle={raffle} /></div>
            <ul className="mt-6 max-w-[68ch] list-disc space-y-2 pl-5 text-[color:var(--muted-foreground)]">
              <li>{ENTRY_MODES[raffle.entry_mode]?.description}</li>
              <li>Los boletos se emiten cuando nuestro equipo verifica el pago. Los pagos en revisión cuentan para el máximo por persona.</li>
              <li>Los pagos enviados antes del cierre se revisan aunque el sorteo ya haya cerrado. Si el sorteo se cancela, te devolvemos el dinero según la <Link href="/reembolsos" className="font-semibold text-[color:var(--foreground)] underline underline-offset-4">política de reembolsos</Link>.</li>
              <li>Participación exclusiva para mayores de 18 años con cédula ecuatoriana.</li>
            </ul>
            {raffle.terms && (
              <div className="mt-6 border-l-4 border-[color:var(--accent)] pl-5">
                <h3 className="text-lg font-bold">Condiciones adicionales de este sorteo</h3>
                <p className="mt-2 whitespace-pre-line text-[color:var(--muted-foreground)]">{raffle.terms}</p>
              </div>
            )}
            <p className="mt-6 text-[color:var(--muted-foreground)]">
              Este sorteo se rige por las <Link href="/bases" className="font-semibold text-[color:var(--foreground)] underline underline-offset-4">bases generales</Link> y los{" "}
              <Link href="/terminos" className="font-semibold text-[color:var(--foreground)] underline underline-offset-4">términos y condiciones</Link>.
            </p>
          </section>

          <section>
            <h2 className="text-3xl sm:text-4xl">Cómo se elige al ganador</h2>
            <p className="mt-4 max-w-[68ch] leading-relaxed text-[color:var(--muted-foreground)]">
              Al cerrar la participación publicamos la huella de una semilla secreta y la huella de la lista de boletos. En la fecha del sorteo revelamos la semilla y el ganador se calcula con un algoritmo público que puedes repetir en la página de resultados.
            </p>
            {raffle.draw_commitment && (
              <dl className="mt-5 space-y-4 rounded-2xl bg-[color:var(--muted)] p-5 text-sm">
                <div><dt className="font-bold">Compromiso de la semilla</dt><dd className="mt-1 break-all font-mono text-xs">{raffle.draw_commitment}</dd></div>
                <div><dt className="font-bold">Huella de los boletos</dt><dd className="mt-1 break-all font-mono text-xs">{raffle.entries_hash}</dd></div>
              </dl>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
