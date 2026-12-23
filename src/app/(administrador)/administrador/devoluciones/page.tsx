import { requirePagePermission } from '../../../../lib/auth/get-user';
import { prisma, toPlain } from '../../../../lib/db';
import { encryptionReady } from '../../../../lib/refunds/crypto';
import { RefundsManagement } from '../../../../components/admin/refunds-management';

export const dynamic = 'force-dynamic';

export default async function RefundsPage() {
  await requirePagePermission('refunds.manage', '/administrador/devoluciones');
  // Sin el número cifrado: el número completo solo sale por la acción auditada
  const select = {
    id: true, transaction_id: true, amount: true, currency: true, reason: true, status: true, bank_name: true, account_type: true, account_last4: true,
    transfer_reference: true, receipt_url: true, dismiss_reason: true, created_at: true, ready_at: true, paid_at: true,
    profiles: { select: { full_name: true, id_number: true, email: true, phone_number: true } },
    raffles: { select: { title: true } },
  } as const;
  const [open, processed] = await Promise.all([
    prisma.refunds.findMany({ where: { status: { in: ['requested', 'ready'] } }, orderBy: { created_at: 'asc' }, select }),
    prisma.refunds.findMany({ where: { status: { in: ['paid', 'dismissed'] } }, orderBy: { updated_at: 'desc' }, take: 300, select }),
  ]);
  return <RefundsManagement refunds={toPlain([...open, ...processed]) as any} encryptionReady={encryptionReady()} />;
}
