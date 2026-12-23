const OFFLINE = 'No hay conexión. Lo que escribiste sigue aquí: vuelve a intentarlo.';

/** Una acción que no llegó al servidor responde como cualquier otro error, para que el formulario nunca quede bloqueado */
export function orOffline<T>(action: Promise<T>): Promise<T> {
  return action.catch(() => ({ success: false, data: null, error: OFFLINE }) as T);
}
