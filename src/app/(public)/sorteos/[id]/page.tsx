import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BuyBar } from "../../../../components/raffles/buy-bar";
import { BuyPanel } from "../../../../components/raffles/buy-panel";
import { PrizeGallery } from "../../../../components/raffles/prize-gallery";
import { PrizeStage } from "../../../../components/raffles/prize-stage";
import { RaffleFacts } from "../../../../components/raffles/raffle-facts";
import { BigTitle } from "../../../../components/site/big-title";
import { Scene } from "../../../../components/site/scene";
import { getCurrentUser } from "../../../../lib/auth/get-user";
import { prisma } from "../../../../lib/db";
import { imageSrc, isOwnImage } from "../../../../lib/image-url";
import { ENTRY_MODES, formatDateTime, formatPrice } from "../../../../lib/raffle/labels";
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
      images: raffle.image_url ? [{ url: isOwnImage(raffle.image_url) ? imageSrc(raffle.image_url, 960) : raffle.image_url }] : undefined,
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

  const now = new Date();
  const buyable = publicState(raffle, now).key === "open" && raffle.entry_mode !== "subscribers_only";

  return (
    // La página es un boleto: el premio y sus datos son el cuerpo; la compra, el talón que acompaña todo el recorrido
    <Scene color="paper" className="prize-page">
      <PrizeStage raffle={raffle} buyable={buyable} />
      <BuyPanel id="comprar" raffle={raffle} now={now} isAuthenticated={Boolean(user)} favorite={favorite} />

      <div className="prize-details">
        <Scene color="gold">
          <BigTitle>Qué incluye</BigTitle>
          <p className="prize-includes">{raffle.prize_description}</p>
          {raffle.description && (
            <>
              <h2 className="mt-12 text-3xl sm:text-4xl">Sobre este sorteo</h2>
              <p className="mt-4 max-w-[68ch] text-lg leading-relaxed whitespace-pre-line">{raffle.description}</p>
            </>
          )}
        </Scene>

        {raffle.photos.length > 0 && (
          <Scene color="night"><PrizeGallery photos={raffle.photos} title={raffle.title} /></Scene>
        )}

        <Scene color="sky">
          <BigTitle>Condiciones</BigTitle>
          <div className="mt-8"><RaffleFacts raffle={raffle} /></div>
          <ul className="mt-8 max-w-[68ch] list-disc space-y-3 pl-5">
            <li>{ENTRY_MODES[raffle.entry_mode]?.description}</li>
            <li>Los boletos se emiten cuando nuestro equipo verifica el pago. Los pagos en revisión cuentan para el máximo por persona.</li>
            <li>Los pagos enviados antes del cierre se revisan aunque el sorteo ya haya cerrado. Si el sorteo se cancela, te devolvemos el dinero según la <Link href="/reembolsos" className="font-semibold underline underline-offset-4">política de reembolsos</Link>.</li>
            <li>Participación exclusiva para mayores de 18 años con cédula ecuatoriana.</li>
          </ul>
          {raffle.terms && (
            <div className="prize-terms">
              <h3 className="text-xl font-bold">Condiciones adicionales de este sorteo</h3>
              <p className="mt-2 max-w-[68ch] whitespace-pre-line">{raffle.terms}</p>
            </div>
          )}
          <p className="mt-8">
            Este sorteo se rige por las <Link href={`/bases?sorteo=${raffle.id}`} className="font-semibold underline underline-offset-4">bases generales</Link> y los{" "}
            <Link href="/terminos" className="font-semibold underline underline-offset-4">términos y condiciones</Link>.
          </p>
        </Scene>

        <Scene color="orange">
          <BigTitle>Cómo se elige al ganador</BigTitle>
          <p className="mt-6 max-w-[68ch] text-lg leading-relaxed">
            Al cerrar la participación publicamos la huella de una semilla secreta y la huella de la lista de boletos. En la fecha del sorteo revelamos la semilla y el ganador se calcula con un algoritmo público que puedes repetir en la página de resultados.
          </p>
          {raffle.draw_commitment && (
            <dl className="mt-8 space-y-4 rounded-2xl bg-[color:var(--card)] p-5 text-sm">
              <div><dt className="font-bold">Compromiso de la semilla</dt><dd className="mt-1 break-all font-mono text-xs">{raffle.draw_commitment}</dd></div>
              <div><dt className="font-bold">Huella de los boletos</dt><dd className="mt-1 break-all font-mono text-xs">{raffle.entries_hash}</dd></div>
            </dl>
          )}
        </Scene>
      </div>

      {buyable && <BuyBar targetId="comprar" price={formatPrice(raffle.ticket_price)} label="Participar" />}
    </Scene>
  );
}
