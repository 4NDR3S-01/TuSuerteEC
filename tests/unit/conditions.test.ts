import { describe, expect, it } from 'vitest';
import { conditionChanges, conditionsNotice, datesToRenew, type Conditions } from '../../src/lib/raffle/conditions';
import { closingOutcome } from '../../src/lib/raffle/goal';

const base: Conditions = { end_date: '2027-01-10T15:00:30.000Z', draw_date: '2027-01-12T15:00:00.000Z', total_winners: 1, max_entries_per_user: 5, min_tickets: 100, min_amount_cents: 20_000, terms: null };

describe('cambio de condiciones', () => {
  it('sin cambios reales no hay nada que avisar', () => {
    expect(conditionChanges(base, { ...base, end_date: new Date('2027-01-10T15:00:00.000Z'), terms: '  ' })).toEqual([]);
  });

  it('muestra antes y después, y el aviso no revela la meta', () => {
    const changes = conditionChanges(base, { ...base, min_tickets: 73, min_amount_cents: 14_600, max_entries_per_user: null, total_winners: 2 });
    expect(changes.map((change) => change.label)).toEqual(['Ganadores', 'Máximo de boletos', 'Meta de boletos', 'Meta de dinero']);
    expect(changes[2]).toMatchObject({ from: '100', to: '73' });
    const notice = conditionsNotice(changes);
    expect(notice).not.toMatch(/73|146|100|200/);
    expect(notice.match(/Bajó la meta/g)).toHaveLength(1);
  });
});

describe('fechas al reanudar', () => {
  const now = new Date('2027-01-11T00:00:00.000Z');
  it('solo pide lo que venció durante la pausa', () => {
    expect(datesToRenew({ ...base, status: 'active' }, now)).toEqual(['end_date', 'draw_date']);
    expect(datesToRenew({ ...base, status: 'active' }, new Date('2027-01-09T00:00:00.000Z'))).toEqual([]);
    expect(datesToRenew({ ...base, status: 'closed' }, now)).toEqual([]);
    expect(datesToRenew({ ...base, status: 'closed' }, new Date('2027-01-13T00:00:00.000Z'))).toEqual(['draw_date']);
    expect(datesToRenew({ ...base, status: 'drawn' }, new Date('2027-01-13T00:00:00.000Z'))).toEqual([]);
  });
});

describe('qué pasa al cerrar', () => {
  const goal = { min_tickets: 10, min_amount_cents: 2000 };
  const run = (tickets: number, cents: number, postponedCount = 0, entryMode = 'hybrid', entries = tickets) => closingOutcome({ entryMode, sales: { tickets, cents }, goal, entries, postponedCount }).outcome;
  it('exige las dos metas y solo posterga una vez', () => {
    expect(run(10, 2000)).toBe('draw');
    expect(run(10, 1999)).toBe('postpone');
    expect(run(9, 5000, 1)).toBe('cancel');
    expect(run(0, 0, 0, 'subscribers_only', 3)).toBe('draw');
    expect(run(0, 0, 1, 'subscribers_only', 0)).toBe('cancel');
  });
});
