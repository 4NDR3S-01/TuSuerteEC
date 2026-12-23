import { requirePagePermission } from '@/lib/auth/get-user';
import { getRaffleSettings } from '@/lib/settings';
import { RaffleTermsForm } from '@/components/admin/settings-form';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function TermsSettingsPage() {
  await requirePagePermission('settings.manage', '/administrador/ajustes/plazos');
  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Plazos" description="Cuánto espera el sistema antes de avanzar, postergar o pasar un premio al suplente." />
      <RaffleTermsForm raffles={await getRaffleSettings()} />
    </div>
  );
}
