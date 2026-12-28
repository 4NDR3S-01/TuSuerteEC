import type { Metadata } from "next";
import Link from "next/link";
import { PageBand } from "../../../components/layout/page-band";
import { RaffleTicket } from "../../../components/raffles/raffle-ticket";
import { RaffleFilters } from "../../../components/raffles/raffle-filters";
import { BigTitle } from "../../../components/site/big-title";
import { ENTRY_MODES, PRIZE_CATEGORIES } from "../../../lib/raffle/labels";
import { listPublicRaffles, type PublicRaffleFilters } from "../../../lib/queries/public";

export const metadata: Metadata = {
  title: "Sorteos abiertos",
  description: "Sorteos abiertos en TuSuerte: premios, precio por boleto, fechas y condiciones de participación.",
  alternates: { canonical: "/sorteos" },
};

type PageProps = {
  searchParams?: Promise<Record<string, string | undefined>>;
};

export default async function PublicRafflesPage({ searchParams }: PageProps) {
  const params = (await searchParams) ?? {};
  const filters: PublicRaffleFilters = {
    q: params.q?.trim() || undefined,
    category: params.category && params.category in PRIZE_CATEGORIES ? params.category : undefined,
    mode: params.mode && params.mode in ENTRY_MODES ? params.mode : undefined,
    sort: (["closing", "newest", "price_asc", "price_desc"] as const).find((value) => value === params.sort),
  };
  const now = new Date();
  const raffles = await listPublicRaffles(filters, 48);
  const hasFilters = Boolean(filters.q || filters.category || filters.mode);

  return (
    <>
      <PageBand
        color="orange"
        title="Sorteos abiertos"
        description="Compara el premio, el precio y la fecha antes de comprar tu boleto."
        aside={<Link href="/resultados" className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">Ver sorteos realizados</Link>}
      >
        <div className="raffle-list-filters"><RaffleFilters action="/sorteos" values={params} /></div>
      </PageBand>

      <div className="mx-auto w-full max-w-7xl px-4 pt-8 pb-16 sm:px-8 sm:pb-24">
        {raffles.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center gap-x-6">
              <h2 className="text-2xl sm:text-3xl" aria-live="polite">{raffles.length === 1 ? "1 sorteo encontrado" : `${raffles.length} sorteos encontrados`}</h2>
              {hasFilters && <Link href="/sorteos" className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">Quitar filtros</Link>}
            </div>
            <ul className="more-raffles raffle-list">
              {raffles.map((raffle) => <li key={raffle.id}><RaffleTicket raffle={raffle} now={now} detailed /></li>)}
            </ul>
          </>
        ) : (
          <div className="raffle-list-empty">
            <BigTitle>{hasFilters ? "Ningún sorteo coincide con tu búsqueda" : "Ahora no hay sorteos en venta"}</BigTitle>
            <p className="mt-5 max-w-2xl text-xl">{hasFilters ? "Prueba con otra categoría o quita los filtros para ver todos." : "Crea tu cuenta ahora y compra apenas abra el próximo."}</p>
            <Link href={hasFilters ? "/sorteos" : "/registro"} className="site-cta mt-8 inline-flex min-h-16 items-center justify-center rounded-full px-10 text-xl font-bold">{hasFilters ? "Ver todos los sorteos" : "Crear cuenta"}</Link>
          </div>
        )}
      </div>
    </>
  );
}
