'use server';

import { revalidatePath } from 'next/cache';
import { AuthorizationError, requirePermission, type User } from '../auth/get-user';
import { SITE_DOCUMENTS, SiteContentError, isSiteDocument, type SiteDocumentId } from '../site/documents';
import { discardDraft, publishDraft, restoreVersion, saveDraft, type EditorState } from '../site/store';

export type SiteResult = { success: true; editor: EditorState } | { success: false; error: string };

async function guarded(id: unknown, work: (id: SiteDocumentId, user: User) => Promise<EditorState>): Promise<SiteResult> {
  try {
    const user = await requirePermission('settings.manage');
    if (!isSiteDocument(id)) return { success: false, error: 'Esa página no existe.' };
    return { success: true, editor: await work(id, user) };
  } catch (error) {
    if (error instanceof SiteContentError || error instanceof AuthorizationError) return { success: false, error: error.message };
    console.error('[sitio]', error);
    return { success: false, error: 'No se pudo guardar. Lo que escribiste sigue aquí: vuelve a intentarlo.' };
  }
}

export async function saveSiteDraft(id: string, state: string, content: unknown): Promise<SiteResult> {
  return guarded(id, (document, user) => saveDraft(document, String(state), content, user));
}

export async function discardSiteDraft(id: string, state: string): Promise<SiteResult> {
  return guarded(id, (document) => discardDraft(document, String(state)));
}

export async function restoreSiteVersion(id: string, state: string, number: number): Promise<SiteResult> {
  return guarded(id, (document, user) => {
    if (!Number.isInteger(number)) throw new SiteContentError('Esa versión ya no existe.');
    return restoreVersion(document, String(state), number, user);
  });
}

export async function publishSite(id: string, state: string): Promise<SiteResult> {
  const result = await guarded(id, (document, user) => publishDraft(document, String(state), user));
  if (result.success && isSiteDocument(id)) {
    revalidatePath(SITE_DOCUMENTS[id].path);
    revalidatePath('/administrador/sitio', 'layout');
  }
  return result;
}
