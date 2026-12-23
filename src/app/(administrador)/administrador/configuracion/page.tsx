import { SettingsForm } from '../../../../components/admin/settings-form';
import { SectionHeader } from '../../../../components/ui/kit';
import { getOutboxStatus } from '../../../../lib/mail-outbox';
import { requirePagePermission } from '../../../../lib/auth/get-user';
import { getContactSettings, getMailSettings, getOrganizerSettings, getRaffleSettings } from '../../../../lib/settings';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  await requirePagePermission('settings.manage', '/administrador/configuracion');
  const [raffles, organizer, contact, mail, outbox] = await Promise.all([getRaffleSettings(), getOrganizerSettings(), getContactSettings(), getMailSettings(), getOutboxStatus()]);

  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Configuración" description="Plazos de los sorteos y datos de tu negocio. Cada cambio queda en la auditoría." />
      <SettingsForm raffles={raffles} organizer={organizer} contact={contact} mail={mail} outbox={outbox} />
    </div>
  );
}
