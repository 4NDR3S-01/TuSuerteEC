import { describe, expect, it } from 'vitest';
import { countText } from '../../src/lib/site/count-text';

describe('cifras que cuentan', () => {
  it('conserva la moneda, los miles y los decimales', () => {
    expect(countText('$1.500,00', 0)).toBe('$0,00');
    expect(countText('$1.500,00', 1234.5)).toBe('$1.234,50');
  });
  it('conserva el texto de alrededor y los enteros', () => {
    expect(countText('3 ganadores', 1.6)).toBe('2 ganadores');
    expect(countText('Avance: 87 %', 40.2)).toBe('Avance: 40 %');
  });
  it('sin cifra devuelve el mismo texto', () => expect(countText('Por definir', 5)).toBe('Por definir'));
});
