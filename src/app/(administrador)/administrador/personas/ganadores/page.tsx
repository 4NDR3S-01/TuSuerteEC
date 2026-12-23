import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { WinnersView } from '@/components/ops/list-views';
import { SectionHeader } from '@/components/ui/kit';
import { Block } from '@/components/ops/block';

export const dynamic = 'force-dynamic';

export default async function AdminWinnersPage({ searchParams }: { searchParams?: SearchParams }) {
  const user = await requirePagePermission('winners.manage', '/administrador/personas/ganadores');
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Ganadores" description="Cada ganador tiene un plazo para aceptar; si no responde, el sistema pasa el premio al suplente. Entrega solo premios aceptados." />
      <Block><WinnersView query={await readParams(searchParams)} user={user} /></Block>
    </div>
  );
}
