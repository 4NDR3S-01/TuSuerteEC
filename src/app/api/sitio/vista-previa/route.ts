import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '../../../../lib/auth/get-user';
import { can } from '../../../../lib/auth/roles';
import { SITE_DOCUMENTS, isSiteDocument } from '../../../../lib/site/documents';
import { PREVIEW_COOKIE } from '../../../../lib/site/store';

export const runtime = 'nodejs';

/** Abre una página pública con los borradores (`?pagina=inicio`) o vuelve a lo publicado (`&salir=1`) */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const id = searchParams.get('pagina');
  const path = isSiteDocument(id) ? SITE_DOCUMENTS[id].path : '/';
  // Dirección relativa: detrás de un proxy, la de la petición no es la pública
  const response = new NextResponse(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store' } });
  if (searchParams.has('salir')) response.cookies.delete(PREVIEW_COOKIE);
  else if (can((await getCurrentUser())?.role, 'settings.manage')) response.cookies.set(PREVIEW_COOKIE, '1', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 3600 });
  else return NextResponse.json({ error: 'No tienes permiso.' }, { status: 403 });
  return response;
}
