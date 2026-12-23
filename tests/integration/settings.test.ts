import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actAs, createUser, prisma, resetDatabase } from './helpers';
import { updateSettings } from '../../src/lib/actions/settings';
import { getContactSettings, getOrganizerSettings, getRaffleSettings } from '../../src/lib/settings';

beforeEach(resetDatabase);
afterEach(() => vi.unstubAllEnvs());

const contact = { email: null, phone: null, whatsapp: null, instagram: null, facebook: null, hours: null };

describe('configuración del negocio', () => {
  it('usa 24 h, 7 y 7 días sin configuración guardada', async () => {
    expect(await getRaffleSettings()).toEqual({ reviewHours: 24, postponeDays: 7, claimDays: 7 });
  });

  it('un dato vacío en el panel usa el valor del entorno', async () => {
    vi.stubEnv('NEXT_PUBLIC_CONTACT_EMAIL', 'respaldo@test.local');
    actAs(await createUser('admin'));
    expect(await updateSettings('contact', { ...contact, email: '  ', whatsapp: '0991234567' })).toEqual({ success: true });
    expect(await getContactSettings()).toMatchObject({ email: 'respaldo@test.local', whatsapp: '0991234567' });
  });

  it('rechaza valores fuera de rango', async () => {
    actAs(await createUser('admin'));
    const raffles = { reviewHours: 24, postponeDays: 7, claimDays: 7 };
    for (const bad of [{ reviewHours: 0 }, { reviewHours: 169 }, { postponeDays: 61 }, { claimDays: 0 }, { claimDays: 1.5 }, { claimDays: '' }]) {
      expect((await updateSettings('raffles', { ...raffles, ...bad })).success, JSON.stringify(bad)).toBe(false);
    }
    expect((await updateSettings('organizer', { legalName: 'X', taxId: '123', address: null })).error).toMatch(/13 dígitos/);
    expect((await updateSettings('contact', { ...contact, email: 'no-es-correo' })).error).toMatch(/correo/i);
    expect((await updateSettings('contact', { ...contact, facebook: 'javascript:alert(1)' })).error).toMatch(/Facebook/);
    expect(await prisma.app_settings.count()).toBe(0);
  });

  it('solo el admin guarda y el cambio queda auditado', async () => {
    const value = { legalName: 'Mi Empresa', taxId: '1790012345001', address: 'Quito' };
    actAs(await createUser('staff'));
    expect((await updateSettings('organizer', value)).success).toBe(false);

    actAs(await createUser('admin'));
    expect((await updateSettings('organizer', value)).success).toBe(true);
    expect(await getOrganizerSettings()).toEqual(value);
    const log = await prisma.audit_logs.findFirstOrThrow({ where: { action: 'settings.update' } });
    expect(log.data).toMatchObject({ to: value });
    expect(log.entity_id).toBe('organizer');
  });
});
