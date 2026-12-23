/** Procesa cada elemento por separado: si uno falla, sigue con los demás y al final informa los errores juntos */
export async function forEachIsolated<T extends { id: string }>(items: readonly T[], run: (item: T) => Promise<void>): Promise<void> {
  const failures: string[] = [];
  for (const item of items) {
    try {
      await run(item);
    } catch (error) {
      failures.push(`${item.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length > 0) throw new Error(failures.join(' | '));
}
