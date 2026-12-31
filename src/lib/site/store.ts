import 'server-only';

import { cache } from 'react';
import { cookies } from 'next/headers';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { SITE } from '../../config/site';
import { recordAudit } from '../audit';
import { getCurrentUser, type User } from '../auth/get-user';
import { can } from '../auth/roles';
import { prisma } from '../db';
import { loadOrganizer } from '../queries/site';
import { getRaffleSettings, type RaffleSettings } from '../settings';
import {
  SiteContentError, contentChanges, defaultContent, defaultDate, parseContent, publishProblems, sameContent, usesTokens,
  type ContentChange, type ContentOf, type SiteContent, type SiteDocumentId,
} from './documents';

type Db = Prisma.TransactionClient | typeof prisma;
export type Published<T = SiteContent> = { content: T; number: number; publishedAt: Date };

/** Sin versiones guardadas rige el texto de fábrica */
const factory = <Id extends SiteDocumentId>(id: Id): Published<ContentOf<Id>> => ({ content: defaultContent(id), number: 0, publishedAt: defaultDate(id) });

function toPublished<Id extends SiteDocumentId>(id: Id, row: { content: Prisma.JsonValue; number: number; published_at: Date } | null): Published<ContentOf<Id>> {
  return row ? { content: parseContent(id, row.content), number: row.number, publishedAt: row.published_at } : factory(id);
}

export async function currentVersion<Id extends SiteDocumentId>(id: Id, db: Db = prisma) {
  return toPublished(id, await db.site_versions.findFirst({ where: { document: id }, orderBy: { number: 'desc' } }));
}

/** La versión que estaba publicada en una fecha; antes de la primera, la primera */
export async function versionAt<Id extends SiteDocumentId>(id: Id, date: Date) {
  const row = await prisma.site_versions.findFirst({ where: { document: id, published_at: { lte: date } }, orderBy: { number: 'desc' } });
  return toPublished(id, row ?? (await prisma.site_versions.findFirst({ where: { document: id }, orderBy: { number: 'asc' } })));
}

export async function versionNumber<Id extends SiteDocumentId>(id: Id, number: number) {
  const row = await prisma.site_versions.findUnique({ where: { document_number: { document: id, number } } });
  return row && toPublished(id, row);
}

export const listVersions = (id: SiteDocumentId) =>
  prisma.site_versions.findMany({ where: { document: id }, orderBy: { number: 'desc' }, select: { number: true, published_at: true, published_by: true } });

// ---------------------------------------------------------------------------
// Vista previa: la galleta solo elige qué ver; quién puede verlo lo decide la sesión
// ---------------------------------------------------------------------------

export const PREVIEW_COOKIE = 'vista-borrador';
export const isPreviewing = cache(async (): Promise<boolean> => {
  if ((await cookies()).get(PREVIEW_COOKIE)?.value !== '1') return false;
  return can((await getCurrentUser())?.role, 'settings.manage');
});

/** El contenido para una página pública: el publicado o, en vista previa, el borrador */
export const loadDocument = cache(async <Id extends SiteDocumentId>(id: Id): Promise<Published<ContentOf<Id>>> => {
  if (await isPreviewing()) {
    const draft = await prisma.site_drafts.findUnique({ where: { document: id } });
    if (draft) return { ...(await currentVersion(id)), content: parseContent(id, draft.content) };
  }
  return currentVersion(id);
}) as <Id extends SiteDocumentId>(id: Id) => Promise<Published<ContentOf<Id>>>;

/** Para páginas que deben salir aunque la base no responda: con el texto de fábrica */
export async function loadTexts<Id extends SiteDocumentId>(id: Id): Promise<ContentOf<Id>> {
  try {
    return (await loadDocument(id)).content;
  } catch (error) {
    console.error(`[sitio] no se pudo cargar «${id}»: sale el texto de fábrica`, error);
    return defaultContent(id);
  }
}

const days = (value: number) => `${value} ${value === 1 ? 'día' : 'días'}`;
export type Deadlines = Pick<RaffleSettings, 'reviewHours' | 'postponeDays' | 'claimDays'>;
export const deadlineTokens = ({ reviewHours, postponeDays, claimDays }: Deadlines): Record<string, string> => ({
  horas_de_revision: `${reviewHours} ${reviewHours === 1 ? 'hora' : 'horas'}`, dias_de_postergacion: days(postponeDays), dias_para_aceptar: days(claimDays),
});

/** Valores de los datos entre llaves; no consulta nada si el texto no los usa */
export async function tokenValues(content: SiteContent): Promise<Record<string, string>> {
  if (!usesTokens(content)) return {};
  const text = JSON.stringify(content);
  // Un plazo inventado sería peor que una página caída; el nombre sí tiene uno por defecto
  const deadlines = /\{(horas|dias)_/.test(text) ? deadlineTokens(await getRaffleSettings()) : {};
  const organizer = text.includes('{organizador}') ? await loadOrganizer().catch(() => null) : null;
  return { ...deadlines, organizador: organizer?.legalName ?? SITE.name };
}

// ---------------------------------------------------------------------------
// Edición
// ---------------------------------------------------------------------------

/** `state` identifica sobre qué se editó: el borrador, o la versión publicada si no hay */
export type EditorState = { state: string; content: SiteContent; hasDraft: boolean; changes: ContentChange[]; problems: string[]; number: number };
const CONFLICT = 'Otra persona cambió este texto mientras editabas. Copia lo que quieras conservar y vuelve a cargar la página.';

async function editorState(id: SiteDocumentId, db: Db): Promise<EditorState> {
  const [published, draft] = [await currentVersion(id, db), await db.site_drafts.findUnique({ where: { document: id } })];
  const content: SiteContent = draft ? parseContent(id, draft.content) : published.content;
  return { state: draft?.token ?? `v${published.number}`, content, hasDraft: Boolean(draft), changes: contentChanges(id, published.content, content), problems: publishProblems(id, content), number: published.number };
}
export const loadEditor = (id: SiteDocumentId) => editorState(id, prisma);

/** Una edición a la vez por documento, siempre sobre lo último que se vio */
function edit<T>(id: SiteDocumentId, state: string, work: (tx: Prisma.TransactionClient, now: EditorState) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sitio:${id}`}))`;
    const now = await editorState(id, tx);
    if (now.state !== state) throw new SiteContentError(CONFLICT);
    return work(tx, now);
  });
}

async function writeDraft(tx: Prisma.TransactionClient, id: SiteDocumentId, content: SiteContent, userId: string) {
  // Igual a lo publicado: no hay borrador que guardar
  if (sameContent(content, (await currentVersion(id, tx)).content)) await tx.site_drafts.deleteMany({ where: { document: id } });
  else {
    const data = { content: content as unknown as Prisma.InputJsonValue, token: randomUUID(), updated_by: userId };
    await tx.site_drafts.upsert({ where: { document: id }, update: data, create: { document: id, ...data } });
  }
  return editorState(id, tx);
}

export function saveDraft(id: SiteDocumentId, state: string, input: unknown, user: User): Promise<EditorState> {
  const content = parseContent(id, input);
  return edit(id, state, (tx, now) => (sameContent(content, now.content) ? Promise.resolve(now) : writeDraft(tx, id, content, user.id)));
}

export function discardDraft(id: SiteDocumentId, state: string): Promise<EditorState> {
  return edit(id, state, async (tx) => {
    await tx.site_drafts.deleteMany({ where: { document: id } });
    return editorState(id, tx);
  });
}

/** Trae una versión anterior como borrador; se publica aparte */
export function restoreVersion(id: SiteDocumentId, state: string, number: number, user: User): Promise<EditorState> {
  return edit(id, state, async (tx) => {
    const row = await tx.site_versions.findUnique({ where: { document_number: { document: id, number } } });
    if (!row) throw new SiteContentError('Esa versión ya no existe.');
    return writeDraft(tx, id, parseContent(id, row.content), user.id);
  });
}

export function publishDraft(id: SiteDocumentId, state: string, user: User): Promise<EditorState> {
  return edit(id, state, async (tx, now) => {
    if (now.changes.length === 0) throw new SiteContentError('No hay cambios que publicar.');
    if (now.problems.length > 0) throw new SiteContentError(now.problems[0]);
    // La primera vez también se guarda el texto de fábrica: es el que rige para los sorteos ya publicados
    const publishedAt = new Date();
    if (now.number === 0) {
      const original = factory(id);
      await tx.site_versions.create({ data: { document: id, number: 1, content: original.content as unknown as Prisma.InputJsonValue, published_at: original.publishedAt < publishedAt ? original.publishedAt : publishedAt } });
    }
    const number = Math.max(now.number, 1) + 1;
    await tx.site_versions.create({ data: { document: id, number, content: now.content as unknown as Prisma.InputJsonValue, published_by: user.id, published_at: publishedAt } });
    await tx.site_drafts.deleteMany({ where: { document: id } });
    await recordAudit({ actorId: user.id, actorRole: user.role, action: 'site.publish', entityType: 'site', entityId: id, data: { number, changes: now.changes.length } }, tx);
    return editorState(id, tx);
  });
}
