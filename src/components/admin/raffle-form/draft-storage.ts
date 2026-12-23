import { EMPTY_RAFFLE_FORM, type RaffleFormState } from '../../../lib/raffle/form';

/** Conserva en este navegador un sorteo a medio escribir. Subir la versión si cambian los campos. */
const KEY = 'tusuerte:sorteo-nuevo';
const VERSION = 1;

export function saveDraft(storage: Storage, form: RaffleFormState): void {
  try {
    storage.setItem(KEY, JSON.stringify({ version: VERSION, form }));
  } catch {
    // Sin espacio o en modo privado: el formulario sigue funcionando
  }
}

export function loadDraft(storage: Storage): RaffleFormState | null {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? 'null') as { version?: number; form?: Record<string, unknown> } | null;
    if (saved?.version !== VERSION || !saved.form) return null;
    const { form } = saved;
    const intact = (Object.keys(EMPTY_RAFFLE_FORM) as Array<keyof RaffleFormState>).every((key) =>
      key === 'image_url' ? form[key] === null || typeof form[key] === 'string' : typeof form[key] === typeof EMPTY_RAFFLE_FORM[key]);
    return intact ? (form as RaffleFormState) : null;
  } catch {
    return null;
  }
}

export function clearDraft(storage: Storage): void {
  try {
    storage.removeItem(KEY);
  } catch {
    // Igual que al guardar
  }
}
