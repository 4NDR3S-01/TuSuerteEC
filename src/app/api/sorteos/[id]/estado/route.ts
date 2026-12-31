import { NextResponse } from 'next/server';
import { loadLiveState } from '../../../../../lib/queries/public';
import { checkAfterVisit } from '../../../../../worker/on-demand';
import type { LiveState } from '../../../../../lib/raffle/live';

export const dynamic = 'force-dynamic';

const REUSE_MS = 1000;
const DRAW_GAP_MS = 3000;
/** Quienes miran a la vez comparten la misma consulta durante un segundo */
const recent = new Map<string, { at: number; state: Promise<LiveState | null> }>();

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const now = new Date();

  let entry = recent.get(id);
  if (!entry || now.getTime() - entry.at >= REUSE_MS) {
    for (const [key, old] of recent) if (now.getTime() - old.at >= REUSE_MS) recent.delete(key);
    entry = { at: now.getTime(), state: loadLiveState(id, now) };
    recent.set(id, entry);
  }

  const headers = { 'Cache-Control': 'no-store' };
  try {
    const state = await entry.state;
    if (!state) return NextResponse.json({ error: 'Sorteo no encontrado' }, { status: 404, headers });
    // Llegó la hora y hay gente mirando: no se espera a la revisión siguiente
    if (state.status === 'closed' && !state.paused && state.drawDate && new Date(state.drawDate) <= now) checkAfterVisit(DRAW_GAP_MS);
    return NextResponse.json({ ...state, serverNow: new Date().toISOString() }, { headers });
  } catch (error) {
    recent.delete(id);
    console.error('[en-vivo]', error);
    return NextResponse.json({ error: 'No disponible' }, { status: 503, headers });
  }
}
