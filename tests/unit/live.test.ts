import { describe, expect, it } from 'vitest';
import { isLiveOver, livePublicState, nextCheck, pollInterval, vacantPlaces, type LiveState } from '../../src/lib/raffle/live';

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

describe('sin insistir a un servidor con problemas', () => {
  const middle = () => 0.5;

  it('con fallos seguidos espera cada vez más, y cerca de la hora unos 15 s como mucho', () => {
    const near = [1, 2, 3, 4, 10].map((failures) => nextCheck(live(), DRAW, failures, middle));
    expect(near).toEqual([6_000, 12_000, 15_000, 15_000, 15_000]);
    expect([1, 2, 3, 10].map((failures) => nextCheck(live(), DRAW - 3_600_000, failures, middle))).toEqual([60_000, 120_000, 120_000, 120_000]);
  });

  it('una espera larga no se pasa del comienzo del tramo rápido', () => {
    expect(nextCheck(live(), DRAW - 150_000, 5, middle)).toBe(30_000);
    expect(nextCheck(live(), DRAW - 120_500, 5, middle)).toBe(3_000);
  });

  it('reparte las consultas: ±25 %', () => {
    expect(nextCheck(live(), DRAW, 1, () => 0)).toBe(4_500);
    expect(nextCheck(live(), DRAW, 1, () => 1)).toBe(7_500);
  });

  it('un resultado muy atrasado se consulta con menos frecuencia', () => {
    expect(nextCheck(live(), DRAW + 599_000, 0, middle)).toBe(3_000);
    expect(nextCheck(live(), DRAW + 601_000, 0, middle)).toBe(30_000);
    expect(nextCheck(live(), DRAW + 86_400_001, 0, middle)).toBe(300_000);
  });
});

describe('puestos desiertos', () => {
  it('son los que no tiene nadie', () => {
    expect(vacantPlaces(3, [1, 3])).toEqual([2]);
    expect(vacantPlaces(2, [1, 2])).toEqual([]);
    expect(vacantPlaces(2, [])).toEqual([1, 2]);
  });
});
