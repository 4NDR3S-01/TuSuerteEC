import { describe, expect, it } from 'vitest';
import type { PublicRaffle } from '../../src/lib/queries/public';
import type { RafflePhoto } from '../../src/lib/raffle/photos';
import { drawSentence, openingAction, openingFor, prizeFigure, titleTuck } from '../../src/lib/site/opening';

const photo = (transparent: boolean): RafflePhoto => ({ url: '/api/files/raffle-prizes/a.webp', caption: null, width: 1600, height: 900, transparent });
const cutout = [photo(true)];
const normal = [photo(false)];
const opening = (prize_category: string | null, photos: RafflePhoto[], cash_amount: number | null = null) => openingFor({ prize_category, photos, cash_amount });

describe('apertura de la portada', () => {
  it('un vehículo sin fondo entra de lado', () => {
    expect(opening('vehicles', cutout)).toBe('side');
  });

  it.each(['electronics', 'other', 'home', null])('%s sin fondo flota', (category) => {
    expect(opening(category, cutout)).toBe('float');
  });

  it.each(['vehicles', 'electronics', 'other', 'travel', null])('%s con foto normal se expande', (category) => {
    expect(opening(category, normal)).toBe('expand');
  });

  it('un viaje se expande aunque la foto sea transparente', () => {
    expect(opening('travel', cutout)).toBe('expand');
  });

  it('manda la foto principal, no las demás', () => {
    expect(opening('vehicles', [photo(false), photo(true)])).toBe('expand');
  });

  it('el dinero con monto muestra la cifra, con o sin foto', () => {
    expect([opening('cash', [], 1500), opening('cash', normal, 1500), opening('cash', cutout, 1500)]).toEqual(['amount', 'amount', 'amount']);
  });

  it('el dinero sin monto usa la foto', () => {
    expect([opening('cash', normal), opening('cash', cutout)]).toEqual(['expand', 'expand']);
  });

  it.each(['vehicles', 'electronics', 'travel', 'cash', 'other', null])('%s sin foto ni monto usa el título', (category) => {
    expect(opening(category, [])).toBe('title');
  });
});

describe('botón y precio de la portada', () => {
  const now = new Date('2027-01-10T12:00:00Z');
  const raffle = (changes: Partial<PublicRaffle> = {}) => ({
    id: 'abc', status: 'active', entry_mode: 'tickets_only', ticket_price: 5, automation_paused_at: null,
    start_date: '2027-01-01T12:00:00Z', end_date: '2027-01-20T12:00:00Z', draw_date: '2027-01-22T12:00:00Z', ...changes,
  }) as PublicRaffle;
  const later = { start_date: '2027-01-15T12:00:00Z' };

  it('abierto: participar', () => {
    expect(openingAction(raffle(), now)).toEqual({ label: 'Participar', href: '/sorteos/abc', price: '$5,00' });
    expect(openingAction(raffle({ entry_mode: 'hybrid', ticket_price: 1250 }), now).price).toBe('$1.250,00');
  });

  it('solo para suscriptores: ver los planes', () => {
    expect(openingAction(raffle({ entry_mode: 'subscribers_only', ticket_price: null }), now)).toEqual({ label: 'Ver planes', href: '/app/planes', price: 'Incluido en tu plan' });
  });

  it('por abrir: ver el premio', () => {
    expect(openingAction(raffle(later), now)).toEqual({ label: 'Ver el premio', href: '/sorteos/abc', price: '$5,00' });
    expect(openingAction(raffle({ ...later, entry_mode: 'subscribers_only', ticket_price: null }), now)).toEqual({ label: 'Ver el premio', href: '/sorteos/abc', price: 'Incluido en tu plan' });
  });
});

describe('monto del premio', () => {
  it('escribe los centavos solo si los hay', () => {
    expect([prizeFigure(1500), prizeFigure(12500.5), prizeFigure(100)]).toEqual(['$1.500', '$12.500,50', '$100']);
  });
});

describe('cuánto tapa la foto al título', () => {
  it('casi nada si alguna letra baja de la línea', () => {
    expect(['Galápagos', 'Consola y televisor', 'Auto, moto', 'JUEGO DE SALA', '$500'].map(titleTuck)).toEqual([-0.05, -0.05, -0.05, -0.05, -0.05]);
  });

  it('el pie de las letras si ninguna baja', () => {
    expect(['Auto cero kilómetros', 'MOTO HONDA'].map(titleTuck)).toEqual([0.17, 0.17]);
  });
});

describe('fecha del sorteo', () => {
  it('se lee en una frase, también sin fecha', () => {
    expect([drawSentence('2027-01-22T17:00:00Z'), drawSentence(null)]).toEqual(['Se sortea el 22 de enero de 2027', 'Fecha del sorteo por definir']);
  });
});
