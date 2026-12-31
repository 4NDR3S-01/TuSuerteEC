import { describe, expect, it } from 'vitest';
import { SITE_DOCUMENTS, contentChanges, defaultContent, fillTokens, isSafeLink, parseContent, publishProblems, sameContent, type SiteDocumentId } from '../../src/lib/site/documents';

const IDS = Object.keys(SITE_DOCUMENTS) as SiteDocumentId[];

describe('contenido del sitio', () => {
  it('los textos de fábrica se pueden publicar y no cambian al guardarlos', () => {
    for (const id of IDS) {
      const original = defaultContent(id);
      expect(publishProblems(id, original), id).toEqual([]);
      const saved = parseContent(id, JSON.parse(JSON.stringify(original)));
      expect(sameContent(saved, original), id).toBe(true);
      expect(contentChanges(id, original, saved), id).toEqual([]);
    }
  });

  it('descarta lo que no conoce y completa lo que falta', () => {
    const home = parseContent('inicio', { fields: { opening_title: 'Hola', malo: 'x' }, sections: [{ id: 'faq', hidden: true }, { id: 'otra' }, { id: 'faq' }] });
    expect(home.fields.malo).toBeUndefined();
    expect(home.fields.opening_title).toBe('Hola');
    expect(home.fields.how_title).toBe('Cómo funciona');
    expect(home.sections).toEqual([{ id: 'faq', hidden: true }, { id: 'more', hidden: false }, { id: 'proof', hidden: false }, { id: 'plans', hidden: false }]);
    for (const junk of [null, 'x', 3, [], { questions: 'x' }]) for (const id of IDS) expect(() => parseContent(id, junk)).not.toThrow();
  });

  it('respeta los límites', () => {
    expect(() => parseContent('inicio', { fields: { opening_title: 'a'.repeat(71) } })).toThrow(/70/);
    expect(() => parseContent('ayuda', { questions: Array(41).fill({}) })).toThrow(/40/);
    expect(() => parseContent('terminos', { intro: '', body: 'a'.repeat(40_001) })).toThrow(/40000/);
  });

  it('no deja publicar vacíos, datos inventados ni enlaces peligrosos', () => {
    const home = defaultContent('inicio');
    expect(publishProblems('inicio', { ...home, fields: { ...home.fields, how_title: '', proof_title: 'En {dias_que_quiera}' } })).toHaveLength(2);
    expect(publishProblems('ayuda', { questions: [] })).toHaveLength(1);
    const [first] = defaultContent('ayuda').questions;
    expect(publishProblems('ayuda', { questions: [first, { ...first, id: 'x' }] })).toEqual(['Pregunta 2: está repetida.']);
    expect(publishProblems('ayuda', { questions: [{ ...first, linkHref: 'javascript:alert(1)', linkLabel: 'x' }] })).toHaveLength(1);
    expect(publishProblems('terminos', { intro: 'a', body: 'sin títulos [x](//malo.com)' })).toHaveLength(2);
    for (const bad of ['//x.com', '/\\x.com', 'http://x.com', 'data:x', ' /x']) expect(isSafeLink(bad), bad).toBe(false);
    for (const good of ['/', '/#planes', '/bases', 'https://x.com/a', 'mailto:a@b.ec']) expect(isSafeLink(good), good).toBe(true);
  });

  it('cuenta los cambios con su antes y después', () => {
    const terms = defaultContent('terminos');
    const changed = { ...terms, body: terms.body.replace('Ser mayor de 18 años', 'Ser mayor de 21 años') };
    expect(contentChanges('terminos', terms, changed).map(({ label }) => label)).toEqual(['Se quita', 'Se agrega']);
    const help = defaultContent('ayuda');
    const [a, b, ...rest] = help.questions;
    expect(contentChanges('ayuda', help, { questions: [b, a, ...rest] })).toMatchObject([{ label: 'Cambia el orden de las preguntas' }]);
    expect(contentChanges('ayuda', help, { questions: [a, ...rest] })).toMatchObject([{ label: 'Se quita una pregunta' }]);
    const home = defaultContent('inicio');
    expect(contentChanges('inicio', home, { ...home, sections: home.sections.map((row) => ({ ...row, hidden: row.id === 'proof' })) })).toMatchObject([{ after: 'Más sorteos · Compruébalo (oculta) · Planes · Preguntas' }]);
  });

  it('cambia solo los datos que existen', () => {
    expect(fillTokens('En {dias} y {constructor}', { dias: '7 días' })).toBe('En 7 días y {constructor}');
  });
});
