import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma, toPlain } from '@/lib/db';
import { isUuid, readParams, type SearchParams } from '@/lib/queries/page';
import { featuredRaffles } from '@/lib/raffle/featured';
import { toRaffleForm } from '@/lib/raffle/form';
import { getRaffleSettings } from '@/lib/settings';
import { RaffleWizard } from '@/components/admin/raffle-form/wizard';

export const dynamic = 'force-dynamic';

export default async function NewRafflePage({ searchParams }: { searchParams?: SearchParams }) {
  await requirePagePermission('raffles.manage', '/administrador/sorteos/nuevo');
  const { copiar } = await readParams(searchParams);
  const [deadlines, featured, source] = await Promise.all([getRaffleSettings(), featuredRaffles(), isUuid(copiar) ? prisma.raffles.findUnique({ where: { id: copiar }, include: { photos: { orderBy: { position: 'asc' } } } }) : null]);
  const copy = source && { id: source.id, title: source.title, form: { ...toRaffleForm(toPlain(source)), title: `${source.title} (copia)`.slice(0, 120), start_date: '', end_date: '', draw_date: '', is_trending: false } };
  return (
    <div className="space-y-6">
      <Link href="/administrador/sorteos" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-[color:var(--muted-foreground)] hover:text-[color:var(--foreground)]"><ArrowLeft className="size-4" aria-hidden /> Todos los sorteos</Link>
      <h1 className="text-2xl font-extrabold sm:text-3xl">Nuevo sorteo</h1>
      <RaffleWizard key={source?.id ?? 'nuevo'} deadlines={deadlines} copy={copy} featured={featured} />
    </div>
  );
}
