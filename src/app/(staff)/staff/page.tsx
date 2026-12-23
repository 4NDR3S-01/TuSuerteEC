import { requirePagePermission } from '@/lib/auth/get-user';
import { formatDate } from '@/lib/format';
import { Block } from '@/components/ops/block';
import { InboxBoard } from '@/components/ops/inbox-board';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function StaffHomePage() {
  const user = await requirePagePermission('staff_panel.access', '/staff');
  const now = new Date();

  return (
    <div className="space-y-10">
      <SectionHeader as="h1" title="Hoy" description={formatDate(now)} />
      <Block>
        <InboxBoard user={user} now={now}>
          <section>
            <h2 className="mb-2 text-sm font-bold">Al revisar un pago</h2>
            <ul className="space-y-2 border-t border-[color:var(--border)] pt-3 text-sm text-[color:var(--muted-foreground)]">
              <li>Apruébalo solo si el monto y la referencia coinciden con el estado de cuenta.</li>
              <li>No puedes revisar tus propios pagos.</li>
              <li>Al rechazar, indica si el dinero llegó: de eso depende la devolución.</li>
            </ul>
          </section>
        </InboxBoard>
      </Block>
    </div>
  );
}
