import { Receipt } from 'lucide-react';
import { requirePageUser } from '@/lib/auth/get-user';
import { pageParam, readParams, type SearchParams } from '@/lib/queries/page';
import { loadMyPayments, loadTodos } from '@/lib/queries/participations';
import { PaymentRows } from '@/components/app/participation-card';
import { TodoList } from '@/components/app/todo-list';
import { Pager } from '@/components/ops/pager';
import { ButtonLink, Card, EmptyState, SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function MyPaymentsPage({ searchParams }: { searchParams?: SearchParams }) {
  const user = await requirePageUser('/app/pagos');
  const query = await readParams(searchParams);
  const [payments, todos] = await Promise.all([loadMyPayments(user.id, pageParam(query.pagina)), loadTodos(user.id, new Date())]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8">
      <SectionHeader as="h1" title="Pagos" description="Tus compras, tus planes y tus devoluciones en un solo lugar." />
      <TodoList todos={todos.filter((todo) => todo.kind !== 'prize')} />
      {payments.rows.length === 0 ? (
        <EmptyState icon={Receipt} title="Todavía no tienes pagos" description="Cuando compres boletos o un plan, aquí verás si ya lo aprobamos." action={<ButtonLink href="/app/sorteos">Ver sorteos</ButtonLink>} />
      ) : (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">Movimientos</h2>
          <Card className="px-5 [&>ul]:border-0"><PaymentRows payments={payments.rows} /></Card>
          <Pager page={payments.page} pages={payments.pages} total={payments.total} params={{}} noun={['pago', 'pagos']} />
        </section>
      )}
    </div>
  );
}
