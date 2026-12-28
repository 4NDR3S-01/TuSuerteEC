import { describe, expect, it } from 'vitest';
import { pendingMigrations } from '../../scripts/pending-migrations.mjs';

const done = (migration_name: string) => ({ migration_name, finished_at: new Date(), rolled_back_at: null });

describe('pendingMigrations', () => {
  it('devuelve las carpetas que aún no se aplican', () => {
    expect(pendingMigrations(['1_a', '2_b'], [done('1_a')])).toEqual(['2_b']);
  });

  it('devuelve vacío si todo está aplicado', () => {
    expect(pendingMigrations(['1_a'], [done('1_a')])).toEqual([]);
  });

  it('cuenta como pendiente la migración a medias o revertida', () => {
    expect(
      pendingMigrations(['1_a'], [{ migration_name: '1_a', finished_at: null, rolled_back_at: null }]),
    ).toEqual(['1_a']);
    expect(
      pendingMigrations(['1_a'], [{ migration_name: '1_a', finished_at: new Date(), rolled_back_at: new Date() }]),
    ).toEqual(['1_a']);
  });
});
