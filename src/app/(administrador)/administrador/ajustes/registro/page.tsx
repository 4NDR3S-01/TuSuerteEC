import Link from 'next/link';
import { ScrollText } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { AUDIT_FILTERS, loadAudit } from '@/lib/queries/audit';
import { isUuid, oneOf, pageParam, readParams, type SearchParams } from '@/lib/queries/page';
import { formatDateTime } from '@/lib/raffle/labels';
import { ListFilters } from '@/components/ops/list-filters';
import { Pager } from '@/components/ops/pager';
import { EmptyState, SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function AuditPage({ searchParams }: { searchParams?: SearchParams }) {
  await requirePagePermission('audit.view', '/administrador/ajustes/registro');
  const query = await readParams(searchParams);
  const state = oneOf(query.estado, Object.keys(AUDIT_FILTERS));
  const entity = isUuid(query.entidad) ? query.entidad : undefined;
  const data = await loadAudit({ state, q: query.q, entity, page: pageParam(query.pagina) });
  const params = { q: query.q, entidad: entity };

  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Registro" description="Quién hizo qué y cuándo, también lo que hizo el sistema. Nadie puede editarlo desde aquí." />
      <ListFilters label="Tipo de movimiento" options={Object.entries(AUDIT_FILTERS).map(([value, { label }]) => ({ value, label }))} value={state} params={params} search="Nombre de quien lo hizo" />
      {entity && <p className="text-sm">Solo se muestran los movimientos de un elemento. <Link href="/administrador/ajustes/registro" className="font-semibold underline">Ver todos</Link></p>}
      {data.rows.length === 0 ? (
        <EmptyState icon={ScrollText} title="No hay movimientos con estos filtros" />
      ) : (
        <>
          <ol className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)] text-sm">
            {data.rows.map((row) => (
              <li key={row.id} className="flex flex-col gap-0.5 py-3 sm:flex-row sm:gap-6">
                <time dateTime={row.at} className="shrink-0 text-[color:var(--muted-foreground)] sm:w-56 sm:pt-0.5">{formatDateTime(row.at)}</time>
                <div className="min-w-0 flex-1">
                  <p className="[overflow-wrap:anywhere]">{row.text}</p>
                  <details>
                    <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs text-[color:var(--muted-foreground)] underline sm:min-h-8">Detalle técnico</summary>
                    <dl className="grid gap-x-4 gap-y-1 pb-2 text-xs [overflow-wrap:anywhere] sm:grid-cols-[7rem_minmax(0,1fr)]">
                      <dt className="text-[color:var(--muted-foreground)]">Acción</dt><dd className="font-mono">{row.action}</dd>
                      <dt className="text-[color:var(--muted-foreground)]">Dirección IP</dt><dd className="font-mono">{row.ip ?? '—'}</dd>
                      <dt className="text-[color:var(--muted-foreground)]">Elemento</dt>
                      <dd className="font-mono">{isUuid(row.entityId) ? <Link href={`?entidad=${row.entityId}`} className="underline">{row.entityType} {row.entityId}</Link> : `${row.entityType} ${row.entityId ?? ''}`}</dd>
                      {row.data !== null && <><dt className="text-[color:var(--muted-foreground)]">Datos</dt><dd><pre className="max-h-64 overflow-auto whitespace-pre-wrap font-mono">{JSON.stringify(row.data, null, 1)}</pre></dd></>}
                    </dl>
                  </details>
                </div>
              </li>
            ))}
          </ol>
          <Pager page={data.page} pages={data.pages} total={data.total} params={{ ...params, estado: state }} noun={['movimiento', 'movimientos']} />
        </>
      )}
    </div>
  );
}
