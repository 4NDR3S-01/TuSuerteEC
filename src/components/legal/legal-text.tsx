import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { isSafeLink } from '../../lib/site/documents';
import { ContactLine, Organizer } from './legal-page';

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]\n]*)\]\(([^)\n]*)\)|\{([^{}\n]*)\}/g;

function inline(text: string, values: Record<string, string>): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, bold, italic, label, href, token] = match;
    if (match.index > last) nodes.push(text.slice(last, match.index));
    last = match.index + whole.length;
    if (bold) nodes.push(<strong key={match.index}>{inline(bold, values)}</strong>);
    else if (italic) nodes.push(<em key={match.index}>{inline(italic, values)}</em>);
    else if (href !== undefined) nodes.push(isSafeLink(href) ? <Link key={match.index} href={href}>{label}</Link> : label);
    else if (token === 'organizador') nodes.push(<Organizer key={match.index} />);
    else if (token === 'contacto') nodes.push(<ContactLine key={match.index} />);
    else nodes.push(Object.hasOwn(values, token) ? values[token] : whole);
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

const plain = (text: string) => text.replace(INLINE, (whole, bold, italic, label) => bold ?? italic ?? label ?? whole);

/** Convierte el texto de `config/legal.ts` en elementos. Nunca interpreta HTML. */
export function legalNodes(body: string, values: Record<string, string>): ReactNode[] {
  const nodes: ReactNode[] = [];
  let list: { ordered: boolean; items: ReactNode[] } | null = null;
  const close = () => {
    if (!list) return;
    const Tag = list.ordered ? 'ol' : 'ul';
    nodes.push(<Tag key={nodes.length}>{list.items}</Tag>);
    list = null;
  };
  for (const line of body.split('\n').map((row) => row.trim())) {
    const item = /^(-|\d+\.) +(.*)$/.exec(line);
    if (item) {
      const ordered = item[1] !== '-';
      if (list && (list as { ordered: boolean }).ordered !== ordered) close();
      list ??= { ordered, items: [] };
      list.items.push(<li key={list.items.length}>{inline(item[2], values)}</li>);
      continue;
    }
    close();
    if (line.startsWith('## ')) nodes.push(<h2 key={nodes.length}>{plain(line.slice(3).trim())}</h2>);
    else if (line) nodes.push(<p key={nodes.length}>{inline(line, values).map((node, index) => <Fragment key={index}>{node}</Fragment>)}</p>);
  }
  close();
  return nodes;
}
