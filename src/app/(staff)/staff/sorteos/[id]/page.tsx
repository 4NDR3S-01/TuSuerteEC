import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { RafflePage } from '@/components/admin/raffle-page';

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ id: string }>; searchParams?: SearchParams };

export default async function StaffRafflePage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const user = await requirePagePermission('raffles.view_all', `/staff/sorteos/${id}`);
  // Un administrador que entra por aquí ve la vista del staff: sus acciones están en su propio panel
  return <RafflePage id={id} user={{ id: user.id, role: 'staff' }} query={await readParams(searchParams)} basePath="/staff/sorteos" />;
}
