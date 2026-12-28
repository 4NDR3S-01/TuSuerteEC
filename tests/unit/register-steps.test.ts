import { describe, expect, it } from 'vitest';
import { REGISTER_STEPS, stepOfField } from '../../src/lib/auth/register-steps';

/** Los campos que valida el registro (RegisterFields en register-form.tsx) */
const FIELDS = ['fullName', 'idNumber', 'phone', 'cityId', 'parishId', 'address', 'email', 'password', 'confirmPassword', 'acceptTerms'];

describe('pasos del registro', () => {
  it('cada campo pertenece a un solo paso y ninguno queda fuera', () => {
    expect(REGISTER_STEPS.flatMap((step) => step.fields).sort()).toEqual([...FIELDS].sort());
  });
  it('los pasos van en orden, con su nombre', () => {
    expect(REGISTER_STEPS.map(({ key, label }) => [key, label])).toEqual([['datos', 'Tus datos'], ['ubicacion', 'Dónde vives'], ['acceso', 'Tu acceso']]);
  });
  it('encuentra el paso de un campo', () => {
    expect(stepOfField('idNumber')).toBe(0);
    expect(stepOfField('address')).toBe(1);
    expect(stepOfField('email')).toBe(2);
  });
  it('un campo desconocido lleva al primer paso', () => expect(stepOfField('otro')).toBe(0));
});
