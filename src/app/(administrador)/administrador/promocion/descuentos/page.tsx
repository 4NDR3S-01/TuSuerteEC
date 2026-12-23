import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma, toPlain } from '@/lib/db';
import { DiscountCodes } from '@/components/admin/marketing-management';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function DiscountsPage() {
  await requirePagePermission('discounts.manage', '/administrador/promocion/descuentos');
  const [codes, raffles] = await Promise.all([
    prisma.discount_codes.findMany({
      where: { source: 'admin' },
      orderBy: { created_at: 'desc' },
      include: {
        raffles: { select: { title: true } },
        _count: { select: { redemptions: { where: { status: { in: ['pending', 'confirmed'] } } } } },
      },
    }),
    prisma.raffles.findMany({ where: { status: { in: ['draft', 'active'] } }, select: { id: true, title: true }, orderBy: { created_at: 'desc' } }),
  ]);

  return (
    <div className="space-y-6">
      <SectionHeader as="h1" title="Códigos de descuento" description="Bajan el precio de boletos o planes. Un uso solo cuenta si el pago no se rechaza." />
      <DiscountCodes codes={toPlain(codes).map(({ _count, raffles: raffle, ...code }) => ({ ...code, uses: _count.redemptions, raffle_title: raffle?.title ?? null }))} raffles={raffles} />
    </div>
  );
}
