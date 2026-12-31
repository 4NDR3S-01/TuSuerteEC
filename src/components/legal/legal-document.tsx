import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate } from '../../lib/format';
import { prisma } from '../../lib/db';
import { isUuid, readParams, type SearchParams } from '../../lib/queries/page';
import { PUBLIC_STATUSES } from '../../lib/queries/public';
import { SITE_DOCUMENTS, type LegalDocumentId } from '../../lib/site/documents';
import { deadlineTokens, listVersions, loadDocument, tokenValues, versionAt, versionNumber } from '../../lib/site/store';
import { getRaffleSettings } from '../../lib/settings';
import { Notice } from '../ui/kit';
import { LegalPage } from './legal-page';
import { legalNodes } from './legal-text';

/**
 * Un documento legal: el vigente, uno anterior (`?version=2`) o, en las bases, el que rige para un sorteo
 * (`?sorteo=…`): la versión y los plazos que había al publicarlo.
 */
export async function LegalDocument({ id, title, searchParams }: { id: LegalDocumentId; title: string; searchParams?: SearchParams }) {
  const { version, sorteo } = await readParams(searchParams);
  const { path } = SITE_DOCUMENTS[id];
  const raffle = id === 'bases' && isUuid(sorteo)
    ? await prisma.raffles.findFirst({ where: { id: String(sorteo), status: { in: PUBLIC_STATUSES } }, select: { title: true, published_at: true, created_at: true, review_hours: true, postpone_days: true, claim_days: true } })
    : null;
  if (sorteo && !raffle) notFound();

  const number = Number(version);
  if (version && (!Number.isInteger(number) || number < 1 || number > 1_000_000)) notFound();
  const document = raffle ? await versionAt(id, raffle.published_at ?? raffle.created_at) : version ? await versionNumber(id, number) : await loadDocument(id);
  if (!document) notFound();

  const [versions, values] = await Promise.all([listVersions(id), tokenValues(document.content)]);
  if (raffle && Object.keys(values).length > 0) {
    const now = await getRaffleSettings();
    Object.assign(values, deadlineTokens({ reviewHours: raffle.review_hours ?? now.reviewHours, postponeDays: raffle.postpone_days ?? now.postponeDays, claimDays: raffle.claim_days ?? now.claimDays }));
  }
  const old = document.number > 0 && document.number !== versions[0]?.number;
  const others = versions.filter((row) => row.number !== document.number);

  return (
    <LegalPage current={path} title={title} intro={document.content.intro} updatedAt={document.publishedAt}
      notice={raffle ? (
        <Notice tone="info" title={`Bases de «${raffle.title}»`}>Son las que estaban publicadas al abrir este sorteo, con sus plazos. <Link href={path} className="underline">Ver las bases vigentes</Link></Notice>
      ) : old ? (
        <Notice tone="info" title="Esta es una versión anterior">Se conserva como referencia. <Link href={path} className="underline">Ver la versión vigente</Link></Notice>
      ) : null}
    >
      {legalNodes(document.content.body, values)}
      {others.length > 0 && (
        <details key="versiones" className="legal-versions">
          <summary>Otras versiones</summary>
          <ul>{others.map((row) => <li key={row.number}><Link href={row.number === versions[0].number ? path : `${path}?version=${row.number}`}>{row.number === versions[0].number ? 'Vigente' : 'Versión'} del {formatDate(row.published_at)}</Link></li>)}</ul>
        </details>
      )}
    </LegalPage>
  );
}
