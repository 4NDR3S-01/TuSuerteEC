import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { RaffleListView } from '@/components/admin/raffle-page/list';
import { SectionHeader } from '@/components/ui/kit';
import { Block } from '@/components/ops/block';

export const dynamic = 'force-dynamic';

export default async function StaffRafflesPage({ searchParams }: { searchParams?: SearchParams }) {
  await requirePagePermission('raffles.view_all', '/staff/sorteos');
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Sorteos" description="Abre un sorteo para ver su etapa, sus pagos, sus boletos y sus ganadores." />
      <Block><RaffleListView query={await readParams(searchParams)} role="staff" basePath="/staff/sorteos" /></Block>
    </div>
  );
}
