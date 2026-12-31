import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REDIRECTS } from '../../src/lib/routes';

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]));
const pages = files('src/app').filter((file) => file.endsWith('page.tsx')).map((file) => '/' + file.split('/').slice(2, -1).filter((part) => !part.startsWith('(')).join('/'));

describe('direcciones de los paneles', () => {
  it('cada dirección anterior lleva en un solo paso a una página que existe', () => {
    const sources = REDIRECTS.map((redirect) => redirect.source);
    expect(new Set(sources).size).toBe(sources.length);
    for (const { source, destination, permanent } of REDIRECTS) {
      expect(permanent).toBe(false);
      expect(pages, `${source} → ${destination}`).toContain(destination.split('?')[0]);
      expect(sources).not.toContain(destination);
      expect(pages, `${source} todavía es una página`).not.toContain(source);
    }
  });

  it('cubre las direcciones que ya salieron en correos y avisos', () => {
    const sources = REDIRECTS.map((redirect) => redirect.source);
    for (const old of ['configuracion', 'devoluciones', 'ganadores', 'usuarios', 'pagos/transacciones', 'pagos/metodos', 'marketing', 'reportes', 'auditoria', 'planes', 'eventos-vivo', 'cuenta']) {
      expect(sources).toContain(`/administrador/${old}`);
    }
    expect(sources).toEqual(expect.arrayContaining(['/staff/eventos-vivo', '/app/participaciones', '/app/settings']));
  });

  it('el código ya no enlaza a direcciones anteriores', () => {
    const outdated = files('src').filter((file) => /\.tsx?$/.test(file) && !file.endsWith('lib/routes.ts')).flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      // La entrada de una sección también sirve para marcarla en el menú
      return REDIRECTS.filter(({ source, destination }) => !destination.startsWith(`${source}/`) && new RegExp(`['"\`]${source}(?=['"\`?#])`).test(text)).map(({ source }) => `${file}: ${source}`);
    });
    expect(outdated).toEqual([]);
  });

  it('las páginas a las que apuntan las secciones existen', () => {
    expect(existsSync('src/components/ops/panels.tsx')).toBe(true);
    const links = Array.from(readFileSync('src/components/ops/panels.tsx', 'utf8').matchAll(/href: '([^']+)'/g), (match) => match[1]);
    expect(links.length).toBeGreaterThan(10);
    for (const link of links) expect(pages).toContain(link);
  });
});
