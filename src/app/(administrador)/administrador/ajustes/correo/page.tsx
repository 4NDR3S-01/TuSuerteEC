import { requirePagePermission } from '@/lib/auth/get-user';
import { getOutboxStatus } from '@/lib/mail-outbox';
import { getMailSettings } from '@/lib/settings';
import { MailForm } from '@/components/admin/settings-form';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function MailSettingsPage() {
  await requirePagePermission('settings.manage', '/administrador/ajustes/correo');
  const [mail, outbox] = await Promise.all([getMailSettings(), getOutboxStatus()]);
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Correo" description="Los avisos que salen a participantes y al equipo." />
      <MailForm mail={mail} outbox={outbox} />
    </div>
  );
}
