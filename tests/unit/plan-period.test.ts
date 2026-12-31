import { describe, expect, it } from 'vitest';
import { addPlanInterval } from '../../src/lib/subscriptions/period';

const next = (from: string, interval = 'month') => addPlanInterval(new Date(from), interval).toISOString();
const utc = (value: string) => new Date(value).toISOString();

describe('períodos de los planes', () => {
  it('un mes después, limitado al último día del mes', () => {
    expect(next('2027-01-31T15:00:00-05:00')).toBe(utc('2027-02-28T15:00:00-05:00'));
    expect(next('2028-01-31T15:00:00-05:00')).toBe(utc('2028-02-29T15:00:00-05:00'));
    expect(next('2027-03-31T00:00:00-05:00')).toBe(utc('2027-04-30T00:00:00-05:00'));
    expect(next('2027-12-15T08:00:00-05:00')).toBe(utc('2028-01-15T08:00:00-05:00'));
  });

  it('cuenta los días en hora de Ecuador, no en la del servidor', () => {
    // En UTC ya es 1 de febrero; en Ecuador todavía es 31 de enero
    expect(next('2027-01-31T23:30:00-05:00')).toBe(utc('2027-02-28T23:30:00-05:00'));
    expect(next('2027-02-28T21:00:00-05:00')).toBe(utc('2027-03-28T21:00:00-05:00'));
  });

  it('un año después, también desde un 29 de febrero', () => {
    expect(next('2028-02-29T10:00:00-05:00', 'year')).toBe(utc('2029-02-28T10:00:00-05:00'));
    expect(next('2027-06-01T10:00:00-05:00', 'year')).toBe(utc('2028-06-01T10:00:00-05:00'));
  });
});
