import { NextResponse } from 'next/server';
import { getCurrentUser } from '../../../../lib/auth/get-user';
import { can, type Permission } from '../../../../lib/auth/roles';
import { toCsv } from '../../../../lib/csv';
import { formatDate, formatDateTime } from '../../../../lib/format';
import { WINNER_FILTERS, loadWinnersForExport, type WinnerFilter } from '../../../../lib/queries/operations';
import { isUuid, oneOf } from '../../../../lib/queries/page';
import { PEOPLE_STATES, loadPeopleForExport } from '../../../../lib/queries/people';
import { loadMonthlyReport, monthlyCsv } from '../../../../lib/queries/reports';
import { ROLE_LABELS, WINNER_STATUS } from '../../../../lib/raffle/labels';

export const runtime = 'nodejs';

type Report = { permission: Permission; build: (query: URLSearchParams) => Promise<string> };

const people = (team: boolean): Report => ({
  permission: 'users.manage',
  build: async (query) => {
    const rows = await loadPeopleForExport({ team, state: oneOf(query.get('estado') ?? undefined, PEOPLE_STATES), q: query.get('q') ?? undefined });
    return toCsv(
      ['Nombre', 'Correo', 'Cédula', 'Rol', 'Teléfono', 'Ciudad', 'Dirección', 'Registro', 'Estado'],
      rows.map((row) => [row.full_name, row.email, row.id_number, ROLE_LABELS[row.role] ?? row.role, row.phone_number, row.city, row.address, formatDate(row.created_at), row.suspended_at ? 'Suspendida' : 'Activa']),
    );
  },
});

const REPORTS: Record<string, Report> = {
  participantes: people(false),
  equipo: people(true),
  ingresos: { permission: 'reports.view', build: async () => monthlyCsv(await loadMonthlyReport()) },
  ganadores: {
    permission: 'winners.manage',
    build: async (query) => {
      const raffleId = query.get('sorteo');
      const state = query.get('estado') ?? 'open';
      const winners = await loadWinnersForExport({
        raffleId: isUuid(raffleId) ? raffleId : undefined,
        state: Object.hasOwn(WINNER_FILTERS, state) ? (state as WinnerFilter) : 'open',
        q: query.get('q') ?? undefined,
      });
      return toCsv(
        ['Sorteo', 'Puesto', 'Boleto', 'Ganador', 'Correo', 'Teléfono', 'Estado', 'Intentos', 'Contactado', 'Entregado'],
        winners.map((winner) => [
          winner.raffles.title, winner.prize_position, winner.raffle_entries?.ticket_number, winner.profiles.full_name, winner.profiles.email, winner.profiles.phone_number,
          WINNER_STATUS[winner.status]?.label ?? winner.status, winner.contact_attempts,
          winner.contacted_at ? formatDateTime(winner.contacted_at) : '', winner.delivered_at ? formatDateTime(winner.delivered_at) : '',
        ]),
      );
    },
  },
};

/** Descargas en CSV: cada informe pide su propio permiso */
export async function GET(request: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Inicia sesión' }, { status: 401 });
  const report = Object.hasOwn(REPORTS, tipo) ? REPORTS[tipo] : null;
  if (!report) return NextResponse.json({ error: 'Informe no encontrado' }, { status: 404 });
  if (!can(user.role, report.permission)) return NextResponse.json({ error: 'No tienes permiso' }, { status: 403 });

  return new NextResponse(await report.build(new URL(request.url).searchParams), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${tipo}_${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
