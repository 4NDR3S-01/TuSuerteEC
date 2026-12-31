import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase } from './helpers';
import {
  createLiveEvent, createPaymentMethod as createMethod, createPlan, createRaffle as create, setLiveEventAlert, setLiveEventStatus, setPlanActive, setPlanFeatured, setRaffleStatus, updateLiveEvent, updatePlan,
  type LiveEventInput, type PaymentMethodInput, type PlanInput, type RaffleInput,
} from '../../src/lib/actions/admin';
import { createDiscountCode, setDiscountCodeActive, type DiscountCodeInput } from '../../src/lib/actions/admin-marketing';

beforeEach(async () => {
  await resetDatabase();
  actAs(await createUser('admin'));
});

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

describe('cobros', () => {
  const method = (manual: object, overrides: Partial<PaymentMethodInput> = {}): PaymentMethodInput => ({
    name: 'Banco', description: null, icon: null, type: 'manual_transfer', is_active: true, instructions: null,
    config: { scopes: ['raffles'], currency: 'USD', manual: { bankName: 'Pichincha', accountNumber: '2201234567', beneficiary: 'Ana Paz', ...manual } }, ...overrides,
  });
  // La validación va antes de pedir la contraseña: ese error prueba que los datos pasaron
  it.each([[{ bankName: '' }, /banco/], [{ beneficiary: '' }, /beneficiario/], [{ accountNumber: '' }, /cuenta real/], [{ accountNumber: '0000000000' }, /cuenta real/]])('no activa una cuenta incompleta: %o', async (manual, message) => {
    expect((await createMethod(method(manual))).error).toMatch(message);
    expect((await createMethod(method(manual, { is_active: false }))).error).toMatch(/contraseña/);
  });
  it('un QR necesita su imagen y todo método un uso', async () => {
    expect((await createMethod(method({}, { type: 'qr_code', config: { scopes: ['raffles'], currency: 'USD', qr: {} } }))).error).toMatch(/imagen/);
    expect((await createMethod(method({}, { config: { scopes: [], currency: 'USD' } }))).error).toMatch(/Elige si/);
  });
  it('no repite una cuenta activa, aunque se escriba con guiones', async () => {
    await prisma.payment_methods.create({ data: { name: 'Actual', type: 'manual_transfer', config: { scopes: ['raffles'], manual: { bankName: 'pichincha', accountNumber: '220-123-4567' } } } });
    expect((await createMethod(method({}))).error).toMatch(/«Actual»/);
    expect((await createMethod(method({ accountNumber: '2209999999' }))).error).toMatch(/contraseña/);
  });
});

describe('planes', () => {
  const plan = (overrides: Partial<PlanInput> = {}): PlanInput => ({ name: 'Oro', description: null, price: 5, currency: 'USD', interval: 'month', benefits: [], max_concurrent_raffles: null, is_active: true, ...overrides });
  it('no hay dos activos con el mismo nombre', async () => {
    expect((await createPlan(plan())).error).toBeNull();
    expect((await createPlan(plan({ name: 'ORO' }))).error).toMatch(/Ya hay un plan activo/);
    expect((await createPlan(plan({ is_active: false }))).error).toBeNull();
    const idle = await prisma.plans.findFirstOrThrow({ where: { is_active: false } });
    expect((await setPlanActive(idle.id, true)).error).toMatch(/Ya hay un plan activo/);
    expect((await setPlanFeatured(idle.id, true)).error).toMatch(/Activa el plan/);
  });
  it('al desactivarlo deja de ser el destacado', async () => {
    await createPlan(plan());
    const { id } = await prisma.plans.findFirstOrThrow();
    for (const off of [() => setPlanActive(id, false), () => updatePlan(id, plan({ is_active: false }))]) {
      await setPlanActive(id, true);
      expect((await setPlanFeatured(id, true)).error).toBeNull();
      expect((await off()).error).toBeNull();
      expect((await prisma.plans.findUniqueOrThrow({ where: { id } })).is_featured).toBe(false);
    }
  });
});

describe('publicar un sorteo', () => {
  const raffle = (overrides: Partial<RaffleInput> = {}): RaffleInput => ({
    title: 'Moto', description: null, prize_description: 'Una moto', prize_category: 'vehicles', photos: [], start_date: null, end_date: inDays(5), draw_date: inDays(9),
    min_tickets: 10, min_amount: 20, entry_mode: 'tickets_only', total_winners: 1, max_entries_per_user: null, ticket_price: 3, status: 'active', ...overrides,
  });
  it('exige una forma de pago para boletos, salvo si es solo para suscriptores', async () => {
    expect((await create(raffle())).error).toMatch(/forma de pago/);
    expect((await create(raffle({ title: 'Gratis', entry_mode: 'subscribers_only', ticket_price: null }))).error).toBeNull();
    const { data } = await create(raffle({ status: 'draft' }));
    expect((await setRaffleStatus(data!.id, 'active')).error).toMatch(/forma de pago/);
    await createPaymentMethod();
    expect((await setRaffleStatus(data!.id, 'active')).error).toBeNull();
  });
  it('no repite el título de otro en curso', async () => {
    await createPaymentMethod();
    await createRaffle({ title: 'Moto' });
    expect((await create(raffle({ title: 'moto' }))).error).toMatch(/Ya hay un sorteo en curso/);
    await prisma.raffles.updateMany({ data: { status: 'completed' } });
    expect((await create(raffle())).error).toBeNull();
  });
});

describe('códigos', () => {
  const code = (overrides: Partial<DiscountCodeInput> = {}): DiscountCodeInput => ({ code: 'PROMO', description: null, discount_type: 'percent', value: 10, applies_to: 'raffles', raffle_id: null, max_uses: null, max_uses_per_user: 1, valid_from: null, valid_until: null, is_active: true, ...overrides });
  it('rechaza los que nadie podría usar', async () => {
    expect((await createDiscountCode(code({ valid_until: inDays(-1) }))).error).toMatch(/ya pasó/);
    expect((await createDiscountCode(code({ raffle_id: randomUUID() }))).error).toMatch(/ya no vende/);
    const done = await createRaffle({ status: 'completed' });
    expect((await createDiscountCode(code({ raffle_id: done.id }))).error).toMatch(/ya no vende/);
    const old = await prisma.discount_codes.create({ data: { code: 'VIEJO', discount_type: 'percent', value: 5, is_active: false, valid_until: new Date(Date.now() - 1000) } });
    expect((await setDiscountCodeActive(old.id, true)).error).toMatch(/ya pasó/);
    expect((await createDiscountCode(code({ raffle_id: (await createRaffle()).id }))).success).toBe(true);
  });
});

describe('transmisiones', () => {
  const event = (overrides: Partial<LiveEventInput> = {}): LiveEventInput => ({ title: 'Sorteo', description: null, start_at: inDays(1), countdown_start_at: null, stream_url: null, raffle_id: null, is_visible: true, ...overrides });
  const make = async (overrides: Partial<LiveEventInput> = {}) => {
    expect((await createLiveEvent(event(overrides))).error).toBeNull();
    return prisma.live_events.findFirstOrThrow({ where: { title: overrides.title ?? 'Sorteo' } });
  };
  it('una fecha futura y una sola por sorteo', async () => {
    expect((await createLiveEvent(event({ start_at: inDays(-1) }))).error).toMatch(/ya pasó/);
    const raffle = await createRaffle();
    const first = await make({ raffle_id: raffle.id });
    expect((await createLiveEvent(event({ raffle_id: raffle.id }))).error).toMatch(/ya tiene una transmisión/);
    expect((await updateLiveEvent(first.id, event({ raffle_id: raffle.id, title: 'Otro' }))).error).toBeNull();
    const canceled = await createRaffle({ status: 'canceled' });
    expect((await createLiveEvent(event({ raffle_id: canceled.id }))).error).toMatch(/cancelado/);
  });
  it('el aviso no reemplaza a otro sin aceptarlo, y se apaga al terminar', async () => {
    const [a, b] = [await make({ title: 'A' }), await make({ title: 'B' })];
    expect((await setLiveEventAlert(a.id, true)).error).toBeNull();
    expect((await setLiveEventAlert(b.id, true)).error).toMatch(/«A» ya está/);
    expect((await setLiveEventAlert(b.id, false)).error).toBeNull();
    expect((await prisma.live_events.findUniqueOrThrow({ where: { id: a.id } })).show_as_alert).toBe(true);
    expect((await setLiveEventAlert(b.id, true, a.id)).error).toBeNull();
    expect(await prisma.live_events.count({ where: { show_as_alert: true } })).toBe(1);
    expect((await setLiveEventStatus(b.id, 'completed')).error).toMatch(/ya cambió de estado/);
    await setLiveEventStatus(b.id, 'live');
    expect((await setLiveEventStatus(b.id, 'completed')).error).toBeNull();
    expect(await prisma.live_events.count({ where: { show_as_alert: true } })).toBe(0);
    expect((await setLiveEventStatus(b.id, 'live')).error).toMatch(/ya cambió de estado/);
  });
});
