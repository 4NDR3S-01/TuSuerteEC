import { Bell } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth/get-user';
import { pageParam, pageRange, readParams, type SearchParams } from '@/lib/queries/page';
import { NoticeList } from '@/components/notifications/notice-list';
import { Pager } from '@/components/ops/pager';
import { EmptyState, SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function NoticesPage({ searchParams }: { searchParams?: SearchParams }) {
  const user = await requirePageUser('/app/avisos');
  const query = await readParams(searchParams);
  const where = { user_id: user.id };
  const [total, unread] = await Promise.all([prisma.notifications.count({ where }), prisma.notifications.count({ where: { ...where, read: false } })]);
  const { page, pages, skip, take } = pageRange(total, pageParam(query.pagina));
  const rows = await prisma.notifications.findMany({ where, orderBy: [{ read: 'asc' }, { created_at: 'desc' }, { id: 'asc' }], skip, take });

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <SectionHeader as="h1" title="Avisos" description="Lo que pasó con tus pagos, tus sorteos y tus premios." />
      {rows.length === 0 ? (
        <EmptyState icon={Bell} title="Todavía no tienes avisos" description="Aquí te contaremos cuando aprobemos un pago, se realice un sorteo o ganes." />
      ) : (
        <>
          <NoticeList unread={unread} notices={rows.map((row) => ({ id: row.id, title: row.title, message: row.message, read: row.read ?? false, actionUrl: row.action_url, at: row.created_at.toISOString() }))} />
          <Pager page={page} pages={pages} total={total} params={{}} noun={['aviso', 'avisos']} />
        </>
      )}
    </div>
  );
}
