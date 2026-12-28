import { describe, expect, it } from 'vitest';
import { isLiveOver, livePublicState, nextCheck, pollInterval, type LiveState } from '../../src/lib/raffle/live';

describe('consulta del sorteo en vivo', () => {
  it('consulta cada 30 s y, desde dos minutos antes, cada 3 s', () => {
    expect(pollInterval(120_001)).toBe(30_000);
    expect(pollInterval(120_000)).toBe(3_000);
    expect(pollInterval(0)).toBe(3_000);
    expect(pollInterval(-60_000)).toBe(3_000);
    expect(pollInterval(Infinity)).toBe(30_000);
  });

  it('termina al sortear o cancelar', () => {
    expect(['active', 'verifying', 'closed', 'drawn', 'completed', 'canceled'].filter(isLiveOver)).toEqual(['drawn', 'completed', 'canceled']);
  });
});

const DRAW = Date.parse('2026-12-28T20:00:00Z');
const live = (changes: Partial<LiveState> = {}): LiveState => ({
  status: 'closed', serverNow: '2026-12-28T19:00:00Z', drawDate: '2026-12-28T20:00:00Z', commitment: null, paused: false, ticketCount: 3, winners: [], ...changes,
});

describe('lo que muestra la página en vivo', () => {
  it('espera la hora y desde ese instante el resultado está pendiente', () => {
    expect(livePublicState(live(), DRAW - 1).key).toBe('closed');
    expect(livePublicState(live(), DRAW).key).toBe('pending_result');
    expect(livePublicState(live({ status: 'active' }), DRAW + 60_000).key).toBe('pending_result');
    expect(livePublicState(live({ status: 'verifying' }), DRAW - 1).key).toBe('verifying');
  });

  it('la pausa manda sobre la hora, pero no sobre un sorteo terminado', () => {
    expect(livePublicState(live({ paused: true }), DRAW + 1).key).toBe('paused');
    expect(livePublicState(live({ paused: true, status: 'drawn' }), DRAW + 1).key).toBe('drawn');
    expect(livePublicState(live({ paused: true, status: 'canceled' }), DRAW + 1).key).toBe('canceled');
  });
});

describe('próxima consulta', () => {
  it('sigue el ritmo de la hora del sorteo; en pausa o sin fecha, sin prisa', () => {
    expect(nextCheck(live(), DRAW - 600_000)).toBe(30_000);
    expect(nextCheck(live(), DRAW - 60_000)).toBe(3_000);
    expect(nextCheck(live(), DRAW + 60_000)).toBe(3_000);
    expect(nextCheck(live({ paused: true }), DRAW + 60_000)).toBe(30_000);
    expect(nextCheck(live({ drawDate: null }), DRAW)).toBe(30_000);
  });

  it('después del sorteo consulta cada cinco minutos, porque un suplente puede cambiar al ganador', () => {
    expect(nextCheck(live({ status: 'drawn' }), DRAW + 1)).toBe(300_000);
    expect(nextCheck(live({ status: 'completed' }), DRAW + 1)).toBeNull();
    expect(nextCheck(live({ status: 'canceled' }), DRAW + 1)).toBeNull();
  });
});
