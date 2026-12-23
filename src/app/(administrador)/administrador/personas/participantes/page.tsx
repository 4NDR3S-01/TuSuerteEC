import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { PeopleListView } from '@/components/admin/people/list';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function AdminPeoplePage({ searchParams }: { searchParams?: SearchParams }) {
  const admin = await requirePagePermission('users.manage', '/administrador/personas/participantes');
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Participantes" description="Abre una cuenta para ver sus boletos, pagos y premios juntos." />
      <PeopleListView team={false} query={await readParams(searchParams)} currentUserId={admin.id} />
    </div>
  );
}
