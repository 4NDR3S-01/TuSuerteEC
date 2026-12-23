import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { loadPerson } from '@/lib/queries/people';
import { PersonView } from '@/components/admin/people/detail';

export const dynamic = 'force-dynamic';

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await requirePagePermission('users.manage', `/administrador/personas/${id}`);
  const person = await loadPerson(id);
  if (!person) notFound();
  const [href, label] = person.role === 'participant' ? ['/administrador/personas/participantes', 'Participantes'] : ['/administrador/personas/equipo', 'Equipo'];
  return (
    <div className="space-y-6">
      <Link href={href} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]"><ArrowLeft className="size-4" aria-hidden /> {label}</Link>
      <PersonView person={person} isSelf={person.id === admin.id} />
    </div>
  );
}
