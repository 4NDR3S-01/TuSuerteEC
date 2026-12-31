import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

/**
 * Con `loading.tsx`, el React incluido en Next 15.5 (19.2 canary) deja la página vieja en pantalla cerca de la mitad de las veces
 * después de guardar algo: el servidor manda la nueva y el navegador no la dibuja. Medido: 7 de 16 con ella, 16 de 16 sin ella.
 * Al pasar a Next 16 se puede volver a medir y quitar esta prueba.
 */
it('las áreas donde se guardan datos no usan loading.tsx', () => {
  const files = readdirSync('src/app', { recursive: true }).map(String);
  expect(files.filter((file) => /(^|\/)loading\.tsx$/.test(file))).toEqual([]);
});
