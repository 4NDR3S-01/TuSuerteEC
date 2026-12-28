/**
 * Migraciones que faltan en la base.
 * Una migración cuenta como aplicada si terminó y no fue revertida.
 */
export function pendingMigrations(folders, applied) {
  const done = new Set(
    applied.filter((m) => m.finished_at && !m.rolled_back_at).map((m) => m.migration_name),
  );
  return folders.filter((name) => !done.has(name));
}
