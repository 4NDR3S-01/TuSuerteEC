import { requirePagePermission } from '@/lib/auth/get-user';
import { loadLiveEvents } from '@/lib/queries/operations';
import { LiveEventsTableWrapper } from '@/components/admin/live-events-table';

export const dynamic = 'force-dynamic';

export default async function AdminLiveEventsPage() {
  await requirePagePermission('live_events.manage', '/administrador/sorteos/transmisiones');
  const { events, totalCount, raffles } = await loadLiveEvents({ drafts: true });
  return <LiveEventsTableWrapper initialEvents={events as any} totalCount={totalCount} availableRaffles={raffles} />;
}
