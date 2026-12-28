import { describe, expect, it } from 'vitest';
import { pickFeatured, publicState } from '../../src/lib/raffle/public-state';

const now = new Date('2026-12-28T12:00:00Z');
const later = '2027-01-10T20:00:00Z';
const earlier = '2026-12-01T20:00:00Z';

const raffle = (overrides: Partial<Parameters<typeof publicState>[0]> = {}) => ({
  status: 'active', start_date: earlier, end_date: '2027-01-05T20:00:00Z', draw_date: later, automation_paused_at: null, ...overrides,
});

describe('estado público de un sorteo', () => {
  it('cada estado tiene su clave y su etiqueta', () => {
    const cases: Array<[Parameters<typeof raffle>[0], string, string]> = [
      [{}, 'open', 'Abierto'],
      [{ start_date: '2027-01-02T15:00:00Z' }, 'upcoming', 'Abre el 2 de enero de 2027'],
      [{ automation_paused_at: earlier }, 'paused', 'En pausa'],
      [{ end_date: '2026-12-28T10:00:00Z' }, 'sale_closed', 'Venta cerrada'],
      [{ status: 'verifying', end_date: earlier }, 'verifying', 'Verificando pagos'],
      [{ status: 'closed', end_date: earlier }, 'closed', 'Cerrado · por sortear'],
      [{ status: 'closed', end_date: earlier, draw_date: earlier }, 'pending_result', 'Resultado pendiente'],
      [{ status: 'drawn', draw_date: earlier }, 'drawn', 'Sorteado'],
      [{ status: 'completed', draw_date: earlier }, 'completed', 'Finalizado'],
      [{ status: 'canceled' }, 'canceled', 'Cancelado'],
    ];
    for (const [overrides, key, label] of cases) expect(publicState(raffle(overrides), now)).toMatchObject({ key, label });
  });

  it('una fecha de sorteo pasada sin resultado queda pendiente', () => {
    expect(publicState(raffle({ end_date: '2026-11-16T20:49:00Z', draw_date: '2026-11-17T20:49:00Z' }), now)).toMatchObject({ key: 'pending_result', label: 'Resultado pendiente' });
  });

  it('justo a la hora de cierre la venta ya está cerrada', () => {
    expect(publicState(raffle({ end_date: now.toISOString(), draw_date: later }), now).key).toBe('sale_closed');
  });

  it('un sorteo cancelado, sorteado o finalizado no se vuelve pausa', () => {
    expect(publicState(raffle({ status: 'drawn', automation_paused_at: earlier }), now).key).toBe('drawn');
  });

  it('sin fechas (vista previa del formulario) se muestra abierto', () => {
    expect(publicState(raffle({ start_date: null, end_date: null, draw_date: null }), now).key).toBe('open');
  });
});

describe('sorteo destacado', () => {
  const open = raffle();
  const paused = raffle({ automation_paused_at: earlier });
  const upcomingSoon = raffle({ start_date: '2027-01-01T15:00:00Z' });
  const upcomingLate = raffle({ start_date: '2027-02-01T15:00:00Z' });

  it('un abierto gana a uno en pausa o por abrir', () => {
    expect(pickFeatured([paused, upcomingSoon, open], now)).toBe(open);
  });

  it('sin abiertos gana el que abre antes, sin importar el orden recibido', () => {
    expect(pickFeatured([upcomingLate, upcomingSoon, paused], now)).toBe(upcomingSoon);
    expect(pickFeatured([upcomingSoon, upcomingLate], now)).toBe(upcomingSoon);
  });

  it('entre abiertos gana el primero recibido', () => {
    const second = raffle({ end_date: '2027-01-20T20:00:00Z' });
    expect(pickFeatured([second, open], now)).toBe(second);
  });

  it('uno en pausa o ya cerrado nunca se destaca', () => {
    expect(pickFeatured([paused], now)).toBeNull();
    expect(pickFeatured([raffle({ end_date: earlier })], now)).toBeNull();
    expect(pickFeatured([], now)).toBeNull();
  });
});
