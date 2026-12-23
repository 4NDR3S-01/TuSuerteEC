import { requirePagePermission } from '@/lib/auth/get-user';
import { getContactSettings, getOrganizerSettings } from '@/lib/settings';
import { BusinessForm } from '@/components/admin/settings-form';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function BusinessSettingsPage() {
  await requirePagePermission('settings.manage', '/administrador/ajustes/negocio');
  const [organizer, contact] = await Promise.all([getOrganizerSettings(), getContactSettings()]);
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Negocio" description="Quién organiza los sorteos y cómo te contactan. Se publica en todo el sitio." />
      <BusinessForm organizer={organizer} contact={contact} />
    </div>
  );
}
