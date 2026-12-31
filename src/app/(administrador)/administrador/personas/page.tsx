import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { PeopleListView } from '@/components/admin/people/list';
import { SectionHeader } from '@/components/ui/kit';
import { TeamMemberDialog } from '@/components/admin/team-member-dialog';
import { Block } from '@/components/ops/block';

export const dynamic = 'force-dynamic';

export default async function AdminPeoplePage({ searchParams }: { searchParams?: SearchParams }) {
  const admin = await requirePagePermission('users.manage', '/administrador/personas');
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Personas" description="Participantes y equipo. Abre una cuenta para ver todo lo suyo junto." action={<TeamMemberDialog />} />
      <Block><PeopleListView query={await readParams(searchParams)} currentUserId={admin.id} /></Block>
    </div>
  );
}
