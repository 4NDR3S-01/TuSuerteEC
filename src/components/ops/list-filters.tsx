import Link from 'next/link';
import { Search } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button, inputStyles } from '../ui/kit';

type Option = { value: string; label: string; count?: number };
type Props = {
  label: string;
  options: Option[];
  value: string;
  /** Parámetros vigentes: se conservan salvo la página y el elemento abierto */
  params: Record<string, string | undefined>;
  /** Texto de ejemplo del buscador; sin él no hay búsqueda */
  search?: string;
};

/** Filtros y búsqueda en la dirección: se pueden compartir, recargar y volver atrás */
export function ListFilters({ label, options, value, params, search }: Props) {
  const hrefOf = (estado: string) => {
    const query = new URLSearchParams();
    for (const [key, param] of Object.entries({ ...params, estado })) if (param) query.set(key, param);
    return `?${query}`;
  };
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div className="flex w-max gap-2">
          {options.map((option) => (
            <Link
              key={option.value}
              href={hrefOf(option.value)}
              scroll={false}
              aria-current={option.value === value ? 'true' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold',
                option.value === value ? 'bg-[color:var(--foreground)] text-[color:var(--background)]' : 'bg-[color:var(--muted)] text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]',
              )}
            >
              {option.label}{option.count !== undefined && <span className="tabular-nums">({option.count})</span>}
            </Link>
          ))}
        </div>
      </nav>
      {search && (
        <form method="get" role="search" className="flex w-full gap-2 xl:w-96">
          {Object.entries({ ...params, estado: value, q: undefined }).map(([key, param]) => param && <input key={key} type="hidden" name={key} value={param} />)}
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Buscar</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[color:var(--muted-foreground)]" aria-hidden />
            <input key={params.q ?? ''} name="q" type="search" defaultValue={params.q ?? ''} placeholder={search} maxLength={100} className={cn(inputStyles, 'pl-10')} />
          </label>
          <Button type="submit" variant="secondary">Buscar</Button>
        </form>
      )}
    </div>
  );
}
