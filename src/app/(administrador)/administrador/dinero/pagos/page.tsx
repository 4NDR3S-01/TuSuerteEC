import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { PaymentsView } from '@/components/ops/list-views';
import { SectionHeader } from '@/components/ui/kit';
import { Block } from '@/components/ops/block';

export const dynamic = 'force-dynamic';

export default async function AdminPaymentsPage({ searchParams }: { searchParams?: SearchParams }) {
  const user = await requirePagePermission('payments.review', '/administrador/dinero/pagos');
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Pagos" description="Compara cada comprobante con el estado de cuenta antes de aprobar. Al aprobar se emiten los boletos o se activa el plan." />
      <Block><PaymentsView query={await readParams(searchParams)} user={user} /></Block>
    </div>
  );
}
