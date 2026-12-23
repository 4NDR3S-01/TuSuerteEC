import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { RafflePage } from '@/components/admin/raffle-page';

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ id: string }>; searchParams?: SearchParams };

export default async function AdminRafflePage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const user = await requirePagePermission('raffles.manage', `/administrador/sorteos/${id}`);
  return <RafflePage id={id} user={user} query={await readParams(searchParams)} basePath="/administrador/sorteos" />;
}
