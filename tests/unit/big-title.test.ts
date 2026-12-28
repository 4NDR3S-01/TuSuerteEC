import { describe, expect, it } from 'vitest';
import { titleScale } from '../../src/lib/site/title-scale';

describe('tamaño de los títulos gigantes', () => {
  it('una palabra corta va al máximo', () => expect(titleScale('Moto')).toBe('xl'));
  it('120 caracteres van al mínimo', () => expect(titleScale(`${'Viaje para dos '.repeat(8).trim()}s`)).toBe('sm'));
  it('una sola palabra de 30 letras va al mínimo', () => expect(titleScale('a'.repeat(30))).toBe('sm'));
  it('los espacios de sobra no cuentan', () => expect(titleScale(`  Moto${' '.repeat(60)}`)).toBe('xl'));
  it('nunca crece al alargar el título', () => {
    const order = ['xl', 'lg', 'md', 'sm'];
    const sizes = Array.from({ length: 60 }, (_, words) => order.indexOf(titleScale('moto '.repeat(words + 1))));
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(new Set(sizes).size).toBe(4);
  });
});
