import { ButtonLink } from '../ui/kit';

/** Paginación por dirección: conserva la búsqueda y los filtros */
export function Pager({ page, pages, total, params, noun }: { page: number; pages: number; total: number; params: Record<string, string | undefined>; noun: [string, string] }) {
  const href = (next: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
    if (next > 1) query.set('pagina', String(next));
    return `?${query}`;
  };
  return (
    <nav aria-label="Páginas" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-[color:var(--muted-foreground)]">
        {total} {total === 1 ? noun[0] : noun[1]}{pages > 1 ? ` · página ${page} de ${pages}` : ''}
      </p>
      {pages > 1 && (
        <div className="flex gap-2">
          {page > 1 && <ButtonLink href={href(page - 1)} variant="secondary">Anterior</ButtonLink>}
          {page < pages && <ButtonLink href={href(page + 1)} variant="secondary">Siguiente</ButtonLink>}
        </div>
      )}
    </nav>
  );
}
