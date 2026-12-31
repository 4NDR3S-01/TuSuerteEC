import { NextResponse } from 'next/server';
import { runIfDue } from '../../../worker/on-demand';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Lo llama Vercel cada 30 minutos (ver `vercel.json`). No hace falta clave: solo adelanta lo que ya toca según las fechas
 * guardadas, no recibe datos, no devuelve ninguno y como mucho corre una vez por minuto.
 */
export async function GET() {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    return NextResponse.json({ ran: await runIfDue(new Date()) }, { headers });
  } catch (error) {
    console.error('[worker] programado:', error);
    return NextResponse.json({ error: 'No se pudo completar' }, { status: 500, headers });
  }
}
