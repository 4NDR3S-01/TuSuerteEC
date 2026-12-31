import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma } from '@/lib/db';
import { SITE_DOCUMENTS, isSiteDocument } from '@/lib/site/documents';
import { listVersions, loadEditor } from '@/lib/site/store';
import { SiteEditor } from '@/components/admin/site-editor/site-editor';
import { SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

export default async function SiteDocumentPage({ params }: { params: Promise<{ pagina: string }> }) {
  const { pagina } = await params;
  if (!isSiteDocument(pagina)) notFound();
  await requirePagePermission('settings.manage', `/administrador/sitio/${pagina}`);
  const [editor, versions] = await Promise.all([loadEditor(pagina), listVersions(pagina)]);
  const authors = await prisma.profiles.findMany({ where: { id: { in: versions.flatMap((row) => row.published_by ?? []) } }, select: { id: true, full_name: true } });
  return (
    <div className="space-y-8">
      <div>
        <Link href="/administrador/sitio" className="mb-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold"><ArrowLeft className="size-4" aria-hidden /> Sitio web</Link>
        <SectionHeader as="h1" title={SITE_DOCUMENTS[pagina].label} />
      </div>
      <SiteEditor id={pagina} initial={editor} versions={versions.map((row) => ({ number: row.number, at: row.published_at.toISOString(), author: authors.find((person) => person.id === row.published_by)?.full_name ?? null }))} />
    </div>
  );
}
