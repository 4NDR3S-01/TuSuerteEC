import { describe, expect, it } from 'vitest';
import { FAQS, HELP_TOPICS } from '../../src/config/help';
import { searchFaqs } from '../../src/lib/site/faq-search';

const find = (query: string) => searchFaqs(FAQS, query).map((faq) => faq.question);

describe('búsqueda en las preguntas frecuentes', () => {
  it('sin nada escrito devuelve todas en su orden', () => {
    expect(searchFaqs(FAQS, '   ')).toEqual([...FAQS]);
  });

  it('ignora tildes, mayúsculas, signos y palabras de relleno', () => {
    expect(find('¿CUÁNTO tarda la VERIFICACION?')).toEqual(['¿Cuánto tarda la verificación de mi pago?']);
  });

  it('entiende plurales y las palabras que usa la gente', () => {
    expect(find('devoluciones')).toContain('¿Cómo recibo una devolución?');
    expect(find('reembolso')[0]).toBe('¿Cómo recibo una devolución?');
    expect(find('clave')[0]).toBe('Olvidé mi contraseña, ¿qué hago?');
    expect(find('gané')[0]).toBe('¿Qué pasa si gano?');
  });

  it('pone primero las que responden en el título', () => {
    expect(find('planes')[0]).toBe('¿Para qué sirven los planes?');
    expect(find('contraseña')[0]).toBe('Olvidé mi contraseña, ¿qué hago?');
  });

  it('exige todas las palabras y no inventa resultados', () => {
    expect(find('pago submarino')).toEqual([]);
  });

  it('solo con palabras de relleno busca lo que se escribió', () => {
    expect(find('que').length).toBeGreaterThan(0);
  });
});

it('cada pregunta pertenece a un tema y ningún tema está vacío', () => {
  const topics = HELP_TOPICS.map((topic) => topic.id);
  expect(FAQS.every((faq) => topics.includes(faq.topic))).toBe(true);
  expect(topics.every((topic) => FAQS.some((faq) => faq.topic === topic))).toBe(true);
});
