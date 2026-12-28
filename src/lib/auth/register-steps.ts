export type RegisterStep = { key: 'datos' | 'ubicacion' | 'acceso'; label: string; fields: string[] };

/** Los pasos del registro y los campos de cada uno */
export const REGISTER_STEPS: ReadonlyArray<RegisterStep> = [
  { key: 'datos', label: 'Tus datos', fields: ['fullName', 'idNumber', 'phone'] },
  { key: 'ubicacion', label: 'Dónde vives', fields: ['cityId', 'parishId', 'address'] },
  { key: 'acceso', label: 'Tu acceso', fields: ['email', 'password', 'confirmPassword', 'acceptTerms'] },
];

/** Paso donde está un campo. Uno desconocido lleva al primero. */
export const stepOfField = (field: string): number => Math.max(0, REGISTER_STEPS.findIndex((step) => step.fields.includes(field)));
