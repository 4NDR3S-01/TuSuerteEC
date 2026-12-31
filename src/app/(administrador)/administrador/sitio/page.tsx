import Link from 'next/link';
import { requirePagePermission } from '@/lib/auth/get-user';
import { prisma } from '@/lib/db';
import { formatDate } from '@/lib/format';
import { SITE_DOCUMENTS, type SiteDocumentId } from '@/lib/site/documents';
import { Badge, SectionHeader } from '@/components/ui/kit';

export const dynamic = 'force-dynamic';

const GROUPS: Array<{ title: string; pages: SiteDocumentId[] }> = [
  { title: 'Páginas', pages: ['inicio', 'ayuda', 'nosotros'] },
  { title: 'Textos legales', pages: ['bases', 'terminos', 'privacidad', 'reembolsos'] },
];
const ROW = 'flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-2 py-3 hover:bg-[color:var(--muted)]/60';

export default async function SitePage() {
  await requirePagePermission('settings.manage', '/administrador/sitio');
  const [versions, drafts] = await Promise.all([
    prisma.site_versions.groupBy({ by: ['document'], _max: { published_at: true, number: true } }),
    prisma.site_drafts.findMany({ select: { document: true } }),
  ]);
  return (
    <div className="space-y-9">
      <SectionHeader as="h1" title="Sitio web" description="Cambia los textos sin tocar el diseño. Nada se publica hasta que lo confirmes." />
      {GROUPS.map((group) => (
        <section key={group.title} className="space-y-3">
          <h2 className="text-lg font-bold">{group.title}</h2>
          <ul className="divide-y divide-[color:var(--border)] border-y border-[color:var(--border)]">
            {group.pages.map((id) => {
              const last = versions.find((row) => row.document === id)?._max;
              return (
                <li key={id}>
                  <Link href={`/administrador/sitio/${id}`} className={ROW}>
                    <span className="font-semibold">{SITE_DOCUMENTS[id].label}</span>
                    <span className="flex items-center gap-3 text-sm text-[color:var(--muted-foreground)]">
                      {drafts.some((row) => row.document === id) && <Badge tone="warning">Borrador sin publicar</Badge>}
                      {last?.published_at ? `Versión ${last.number}, ${formatDate(last.published_at)}` : 'Texto original'}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="text-sm text-[color:var(--muted-foreground)]">El contacto y los datos del organizador se cambian en <Link href="/administrador/ajustes/negocio" className="font-semibold underline">Ajustes › Negocio</Link>; los planes, en <Link href="/administrador/promocion/planes" className="font-semibold underline">Promoción</Link>.</p>
    </div>
  );
}
