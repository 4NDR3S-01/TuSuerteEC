import { describe, expect, it } from 'vitest';
import { searchTerm } from '../../src/lib/queries/page';
import { ecuadorDay } from '../../src/lib/format';
import { orOffline } from '../../src/lib/offline';
import { withSearch } from '../../src/lib/auth/roles';

describe('texto de búsqueda', () => {
  it('quita lo que la base de datos rechaza y limita el largo', () => {
    expect(searchTerm('  ana\0  ')).toBe('ana');
    expect(searchTerm('\0')).toBeNull();
    expect(searchTerm(undefined)).toBeNull();
    expect(searchTerm('x'.repeat(200))).toHaveLength(100);
  });
});

describe('fecha de Ecuador en los archivos', () => {
  it('a las 20:00 en Ecuador sigue siendo el mismo día', () => {
    expect(ecuadorDay(new Date('2027-02-01T01:00:00Z'))).toBe('2027-01-31');
  });
});

describe('orOffline', () => {
  it('convierte un corte de conexión en un mensaje y deja pasar lo demás', async () => {
    expect(await orOffline(Promise.resolve({ success: true }))).toEqual({ success: true });
    const failed = await orOffline<{ success: boolean; error?: string }>(Promise.reject(new TypeError('Failed to fetch')));
    expect(failed).toMatchObject({ success: false, error: expect.stringContaining('No hay conexión') });
  });
});

describe('volver a la página pedida tras iniciar sesión', () => {
  it('conserva los filtros de la dirección', () => {
    expect(withSearch('/app/participaciones', '?estado=terminados')).toBe('/app/participaciones?estado=terminados');
    expect(withSearch('/app', '')).toBe('/app');
  });
});
