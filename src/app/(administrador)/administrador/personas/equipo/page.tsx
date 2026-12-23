import { requirePagePermission } from '@/lib/auth/get-user';
import { readParams, type SearchParams } from '@/lib/queries/page';
import { PeopleListView } from '@/components/admin/people/list';
import { SectionHeader } from '@/components/ui/kit';
import { TeamMemberDialog } from '@/components/admin/team-member-dialog';
import { Block } from '@/components/ops/block';

export const dynamic = 'force-dynamic';

export default async function AdminTeamPage({ searchParams }: { searchParams?: SearchParams }) {
  const admin = await requirePagePermission('users.manage', '/administrador/personas/equipo');
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Equipo" description="Cuentas de staff y administradores: quién entra a los paneles y con qué rol." action={<TeamMemberDialog />} />
      <Block><PeopleListView team={true} query={await readParams(searchParams)} currentUserId={admin.id} /></Block>
    </div>
  );
}
