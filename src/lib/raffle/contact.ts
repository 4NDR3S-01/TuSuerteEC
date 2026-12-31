/** Resultado de intentar hablar con quien ganó */
export const CONTACT_RESULTS = {
  spoke: 'Hablé con la persona',
  no_answer: 'No contestó',
  wrong_number: 'El número no es correcto',
} as const;
export type ContactResult = keyof typeof CONTACT_RESULTS;

export const OWN_PRIZE = 'Es tu premio: lo gestiona otra persona del equipo.';
