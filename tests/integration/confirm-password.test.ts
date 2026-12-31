import { beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, actAs, createUser, prisma, resetDatabase } from './helpers';
import { createPaymentMethod, createTeamMember, deletePaymentMethod, setPaymentMethodActive, updatePaymentMethod, updateUserRole } from '../../src/lib/actions/admin';
import { updateReferralSettings } from '../../src/lib/actions/admin-marketing';

import { DEFAULT_REFERRAL_SETTINGS } from '../../src/lib/settings';

beforeEach(async () => {
  await resetDatabase();
  actAs(await createUser('admin'));
});

const method = { name: 'Banco', description: null, icon: null, type: 'manual_transfer' as const, is_active: true, instructions: null, config: { scopes: ['raffles' as const], manual: { bankName: 'Uno', accountNumber: '2200000001', beneficiary: 'Ana Paz' } } };

describe('contraseña de nuevo', () => {
  it('dar administración la pide; dar staff no', async () => {
    const other = await createUser();
    const roleOf = async () => (await prisma.profiles.findUniqueOrThrow({ where: { id: other.id } })).role;
    expect((await updateUserRole(other.id, 'admin')).error).toMatch(/contraseña/);
    expect((await updateUserRole(other.id, 'admin', 'Otra12345')).error).toMatch(/no es tu contraseña/);
    expect(await roleOf()).toBe('participant');
    expect((await updateUserRole(other.id, 'staff')).success).toBe(true);
    expect((await updateUserRole(other.id, 'admin', PASSWORD)).success).toBe(true);
    expect(await roleOf()).toBe('admin');
    const member = { fullName: 'Ana Admin', email: 'ana-admin@test.local', idNumber: '1710034065', phoneNumber: '0991234567', role: 'admin' as const };
    expect((await createTeamMember(member)).error).toMatch(/contraseña/);
    expect(await prisma.users.count({ where: { email: member.email } })).toBe(0);
    expect((await createTeamMember({ ...member, password: PASSWORD })).error).toBeNull();
  });

  it('cambiar dónde se cobra la pide siempre', async () => {
    expect((await createPaymentMethod(method)).error).toMatch(/contraseña/);
    const { data } = await createPaymentMethod(method, PASSWORD);
    const id = data!.id;
    const changed = { ...method, config: { ...method.config, manual: { bankName: 'Otro', accountNumber: '2200000002', beneficiary: 'Ana Paz' } } };
    for (const result of [await updatePaymentMethod(id, changed), await setPaymentMethodActive(id, false, 'mala'), await deletePaymentMethod(id)]) expect(result.error).toMatch(/contraseña/);
    expect(await prisma.payment_methods.findUniqueOrThrow({ where: { id } })).toMatchObject({ is_active: true, config: { manual: { bankName: 'Uno' } } });
    expect((await updatePaymentMethod(id, changed, PASSWORD)).error).toBeNull();
    expect((await setPaymentMethodActive(id, false, PASSWORD)).error).toBeNull();
    expect((await deletePaymentMethod(id, PASSWORD)).error).toBeNull();
  });

  it('los descuentos por invitar la piden, y adivinarla se bloquea', async () => {
    const settings = { ...DEFAULT_REFERRAL_SETTINGS, enabled: true, percent: 10, validityDays: 90 };
    expect((await updateReferralSettings(settings)).success).toBe(false);
    expect((await updateReferralSettings(settings, PASSWORD)).success).toBe(true);
    for (let i = 0; i < 10; i += 1) await updateReferralSettings(settings, 'mala');
    expect((await updateReferralSettings(settings, PASSWORD)).error).toMatch(/Demasiados intentos/);
  });
});
