import type { Metadata } from "next";
import Link from "next/link";
import { PageBand } from "../../../components/layout/page-band";
import { RaffleTicket } from "../../../components/raffles/raffle-ticket";
import { RaffleFilters } from "../../../components/raffles/raffle-filters";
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
  const raffles = await listPublicRaffles(filters, 48);
  const hasFilters = Boolean(filters.q || filters.category || filters.mode);

  return (
    <>
      <PageBand
        title="Sorteos abiertos"
        description="Compara el premio, el precio y la fecha antes de comprar tu boleto."
        aside={<Link href="/resultados" className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">Ver sorteos realizados</Link>}
      >
        <div className="mt-8"><RaffleFilters action="/sorteos" values={params} /></div>
      </PageBand>

      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-8 sm:pb-20">
        <p className="mb-5 flex flex-wrap items-center gap-x-5 text-[color:var(--muted-foreground)]" aria-live="polite">
          {raffles.length > 0 && <span>{raffles.length === 1 ? "1 sorteo encontrado" : `${raffles.length} sorteos encontrados`}</span>}
          {hasFilters && raffles.length > 0 && <Link href="/sorteos" className="inline-flex min-h-11 items-center font-bold text-[color:var(--foreground)] underline underline-offset-4">Quitar filtros</Link>}
        </p>
        {raffles.length > 0 ? (
          <div className="space-y-5">{raffles.map((raffle) => <RaffleTicket key={raffle.id} raffle={raffle} headingLevel="h2" />)}</div>
        ) : (
          <div className="max-w-2xl py-6">
            <h2 className="text-3xl sm:text-4xl">{hasFilters ? "Ningún sorteo coincide con tu búsqueda" : "Ahora no hay sorteos en venta"}</h2>
            <p className="mt-4 text-lg text-[color:var(--muted-foreground)]">{hasFilters ? "Prueba con otra categoría o quita los filtros para ver todos." : "Crea tu cuenta ahora y compra apenas abra el próximo."}</p>
            <Link href={hasFilters ? "/sorteos" : "/registro"} className="mt-6 inline-flex min-h-13 items-center rounded-full bg-[color:var(--accent)] px-7 font-bold text-[#0d1b45] hover:underline">{hasFilters ? "Ver todos los sorteos" : "Crear cuenta"}</Link>
          </div>
        )}
      </div>
    </>
  );
}
