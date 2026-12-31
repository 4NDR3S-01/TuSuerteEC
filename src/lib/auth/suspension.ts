/** Motivos de suspensión. `label` lo elige la administración; `message` es lo único que ve la persona. */
export const SUSPENSION_REASONS = {
  payment: { label: 'Pago en revisión', message: 'Estamos revisando un pago tuyo.' },
  identity: { label: 'Confirmar identidad', message: 'Necesitamos confirmar tu identidad.' },
  duplicate: { label: 'Más de una cuenta', message: 'Encontramos más de una cuenta a tu nombre.' },
  rules: { label: 'Incumplimiento de las bases', message: 'Se incumplieron las bases o los términos del sitio.' },
  review: { label: 'Revisión de la cuenta', message: 'Estamos revisando tu cuenta.' },
} as const;
export type SuspensionCode = keyof typeof SUSPENSION_REASONS;

export const SUSPENDED_PATH = '/cuenta-suspendida';

export const isSuspensionCode = (value: unknown): value is SuspensionCode => typeof value === 'string' && Object.hasOwn(SUSPENSION_REASONS, value);

export function suspensionReason(code: string | null | undefined) {
  return SUSPENSION_REASONS[isSuspensionCode(code) ? code : 'review'];
}
