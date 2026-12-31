import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { LEGAL_NAV_ITEMS } from '../../config/navigation';
import { SITE } from '../../config/site';
import { loadContact, loadOrganizer } from '../../lib/queries/site';
import { formatDate } from '../../lib/raffle/labels';
import { PageBand } from '../layout/page-band';
import { Notice } from '../ui/kit';
import { LegalIndex } from './legal-index';

type Heading = ReactElement<{ children: string; id?: string }>;

const isHeading = (node: ReactNode): node is Heading => isValidElement(node) && node.type === 'h2';

/** «3. Participación y pagos» → «participacion-y-pagos»: el ancla no cambia si cambia el número */
const anchor = (title: string) => title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^[\d.\s]+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Plantilla común de los documentos legales. Cada `<h2>` recibe su ancla y sale en el índice. */
export function LegalPage({ title, intro, current, updatedAt, notice, children }: { title: string; intro: string; current: string; updatedAt: Date; notice?: ReactNode; children: ReactNode }) {
  const nodes = Children.toArray(children);
  const sections = nodes.filter(isHeading).map(({ props }) => ({ id: anchor(props.children), title: props.children }));
  return (
    <>
      <PageBand title={title} description={`Última actualización: ${formatDate(updatedAt)}`}>
        <nav aria-label="Documentos legales" className="legal-documents">
          <ul>
            {LEGAL_NAV_ITEMS.map((item) => (
              <li key={item.href}><Link href={item.href} aria-current={item.href === current ? 'page' : undefined}>{item.label}</Link></li>
            ))}
          </ul>
        </nav>
      </PageBand>
      <div className="legal">
        <LegalIndex sections={sections} />
        <article className="prose-legal">
          {!SITE.legalReviewed && (
            <Notice tone="warning" icon={AlertTriangle} title="Documento en revisión">
              Este texto está pendiente de revisión legal y puede cambiar. Ante cualquier duda, contáctanos antes de participar.
            </Notice>
          )}
          {notice && <div className="mt-4">{notice}</div>}
          <p className="legal-intro">{intro}</p>
          {nodes.map((node) => (isHeading(node) ? cloneElement(node, { id: anchor(node.props.children) }) : node))}
        </article>
      </div>
    </>
  );
}

/** Identificación del organizador con los datos configurados (o un texto genérico si faltan) */
export async function Organizer() {
  const { legalName, taxId, address } = await loadOrganizer();
  return (
    <>
      <strong>{legalName ?? SITE.name}</strong>
      {taxId ? `, con RUC ${taxId}` : ''}
      {address ? `, domiciliado en ${address}` : ''}
    </>
  );
}

export async function ContactLine() {
  const { email, phone, whatsapp } = await loadContact();
  if (!email && !phone && !whatsapp) {
    return <>a través de los canales indicados en el <Link href="/ayuda#contacto">centro de ayuda</Link></>;
  }
  return (
    <>
      {email && <>al correo <a href={`mailto:${email}`}>{email}</a></>}
      {email && (phone || whatsapp) && ' o '}
      {(whatsapp || phone) && <>al teléfono {whatsapp ?? phone}</>}
    </>
  );
}
