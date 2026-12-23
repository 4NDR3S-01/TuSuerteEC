import Link from 'next/link';
import { Download, Users } from 'lucide-react';
import { oneOf, pageParam } from '../../../lib/queries/page';
import { PEOPLE_STATES, loadPeople, type PeopleState } from '../../../lib/queries/people';
import { ROLE_LABELS, formatDate } from '../../../lib/raffle/labels';
import { ListFilters } from '../../ops/list-filters';
import { Pager } from '../../ops/pager';
import { Badge, EmptyState, buttonStyles } from '../../ui/kit';

const LABELS: Record<PeopleState, string> = { todas: 'Todas', activas: 'Activas', suspendidas: 'Suspendidas' };

/** Cuentas: cada fila abre la ficha, donde están las acciones */
export async function PeopleListView({ team, query, currentUserId }: { team: boolean; query: Record<string, string | undefined>; currentUserId: string }) {
  const state = oneOf(query.estado, PEOPLE_STATES);
  const data = await loadPeople({ team, state, q: query.q, page: pageParam(query.pagina) });
  const exportQuery = new URLSearchParams({ estado: state, ...(query.q ? { q: query.q } : {}) });

  return (
    <div className="space-y-5">
      <ListFilters label="Estado de la cuenta" options={PEOPLE_STATES.map((value) => ({ value, label: LABELS[value], count: data.counts[value] }))} value={state} params={{ q: query.q }} search="Nombre, cédula, correo o teléfono" />
      {data.rows.length === 0 ? (
        <EmptyState icon={Users} title={query.q ? 'Ninguna cuenta coincide' : 'No hay cuentas aquí'} description={query.q ? 'Prueba con la cédula o el correo completos.' : undefined} />
      ) : (
        <>
          <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
            {data.rows.map((person) => (
              <li key={person.id}>
                <Link href={`/administrador/personas/${person.id}`} className="grid gap-1 px-2 py-3.5 text-sm hover:bg-[color:var(--muted)]/60 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-6">
                  <span className="min-w-0">
                    <span className="block font-semibold [overflow-wrap:anywhere]">{person.full_name}{person.id === currentUserId && ' (tú)'}</span>
                    <span className="block text-xs text-[color:var(--muted-foreground)] [overflow-wrap:anywhere]">{person.email}</span>
                  </span>
                  <span className="text-xs text-[color:var(--muted-foreground)]">Cédula {person.id_number} · {person.phone_number}<span className="block">Desde el {formatDate(person.created_at)}</span></span>
                  <span className="flex flex-wrap gap-2 sm:justify-end">
                    {team && <Badge tone="info">{ROLE_LABELS[person.role] ?? person.role}</Badge>}
                    <Badge tone={person.suspended_at ? 'danger' : 'success'}>{person.suspended_at ? 'Suspendida' : 'Activa'}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pager page={data.page} pages={data.pages} total={data.total} params={{ estado: state, q: query.q }} noun={['cuenta', 'cuentas']} />
          {/* Descarga: un enlace normal, no una navegación de la aplicación */}
          <a href={`/api/reportes/${team ? 'equipo' : 'participantes'}?${exportQuery}`} download className={buttonStyles({ variant: 'secondary' })}><Download aria-hidden /> Descargar en CSV</a>
        </>
      )}
    </div>
  );
}
