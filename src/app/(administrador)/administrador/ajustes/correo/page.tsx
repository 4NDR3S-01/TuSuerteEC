import { requirePagePermission } from '@/lib/auth/get-user';
import { getOutboxStatus, listFailedMails } from '@/lib/mail-outbox';
import { getMailSettings } from '@/lib/settings';
import { pageParam, readParams, type SearchParams } from '@/lib/queries/page';
import { FailedMails } from '@/components/admin/failed-mails';
import { MailForm } from '@/components/admin/settings-form';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function MailSettingsPage({ searchParams }: { searchParams?: SearchParams }) {
  await requirePagePermission('settings.manage', '/administrador/ajustes/correo');
  const [mail, outbox, failed] = await Promise.all([getMailSettings(), getOutboxStatus(), listFailedMails(pageParam((await readParams(searchParams)).pagina))]);
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Correo" description="Los avisos que salen a participantes y al equipo." />
      <MailForm mail={mail} outbox={outbox} />
      {failed.total > 0 && <FailedMails data={failed} />}
    </div>
  );
}
