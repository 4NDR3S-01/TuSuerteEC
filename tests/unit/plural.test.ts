import { describe, expect, it } from 'vitest';
import { plural } from '../../src/lib/format';

describe('plural', () => {
  it('usa el singular solo con uno', () => {
    expect(plural(1, 'boleto')).toBe('1 boleto');
    expect(plural(0, 'boleto')).toBe('0 boletos');
    expect(plural(3, 'suscripción', 'suscripciones')).toBe('3 suscripciones');
  });
});
