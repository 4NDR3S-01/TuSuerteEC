import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { RefundsView } from '@/components/ops/list-views';
import { SectionHeader } from '@/components/ui/kit';
import { Block } from '@/components/ops/block';

export const dynamic = 'force-dynamic';

export default async function RefundsPage({ searchParams }: { searchParams?: SearchParams }) {
  const user = await requirePagePermission('refunds.manage', '/administrador/dinero/devoluciones');
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Devoluciones" description="Haz la transferencia desde tu banco y registra aquí la referencia y el comprobante. El participante recibe un aviso." />
      <Block><RefundsView query={await readParams(searchParams)} user={user} /></Block>
    </div>
  );
}
