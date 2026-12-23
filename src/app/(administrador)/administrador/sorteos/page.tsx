import { redirect } from 'next/navigation';
import { Plus } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { RaffleListView } from '@/components/admin/raffle-page/list';
import { ButtonLink, SectionHeader } from '@/components/ui/kit';
import { Block } from '@/components/ops/block';

export const dynamic = 'force-dynamic';

export default async function AdminRafflesPage({ searchParams }: { searchParams?: SearchParams }) {
  const user = await requirePagePermission('raffles.manage', '/administrador/sorteos');
  const query = await readParams(searchParams);
  if (query.crear === 'true') redirect('/administrador/sorteos/nuevo');
  return (
    <div className="space-y-6">
      <SectionHeader
        as="h1"
        title="Sorteos"
        description="Tú publicas; el sistema cierra la venta, comprueba la meta, sortea a la hora y finaliza cuando se entregan los premios."
        action={<ButtonLink href="/administrador/sorteos/nuevo"><Plus aria-hidden /> Nuevo sorteo</ButtonLink>}
      />
      <Block><RaffleListView query={query} role={user.role} basePath="/administrador/sorteos" /></Block>
    </div>
  );
}
