import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { actAs, createPaymentMethod, createRaffle, createUser, prisma, resetDatabase, uniqueReference } from './helpers';
import { GET } from '../../src/app/api/files/[...path]/route';
import { createManualTransferPayment } from '../../src/app/(app)/app/sorteos/[id]/actions';
import { dismissRefund, markRefundPaid, revealRefundAccount, submitRefundAccount } from '../../src/lib/actions/refunds';
import { approveManualPayment, rejectManualPayment } from '../../src/lib/payments/approve-manual-payment';
import { loadMonthlyReport } from '../../src/lib/queries/reports';
import { cancelRaffle } from '../../src/lib/raffle/cancel';
import { SYSTEM_ACTOR } from '../../src/lib/audit';
import { createRefund, remindMissingAccounts } from '../../src/lib/refunds/service';
import { UPLOADS_DIR } from '../../src/lib/uploads';

beforeEach(async () => {
  vi.stubEnv('DATA_ENCRYPTION_KEY', randomBytes(32).toString('base64'));
  await resetDatabase();
});

type Person = Awaited<ReturnType<typeof createUser>>;
const DAY = 86_400_000;
const ACCOUNT = { bankName: 'Banco Pichincha', accountType: 'savings', accountNumber: '2200123456' };

async function setup(raffleOverrides: Parameters<typeof createRaffle>[0] = {}) {
  const [admin, staff, buyer, method, raffle] = await Promise.all([
    createUser('admin'), createUser('staff'), createUser(), createPaymentMethod(), createRaffle({ entry_mode: 'tickets_only', ticket_price: 5, ...raffleOverrides }),
  ]);
  return { admin, staff, buyer, method, raffle };
}

async function pay(raffleId: string, methodId: string, buyer: Person, tickets = 1) {
  actAs(buyer);
  const result = await createManualTransferPayment(raffleId, { paymentMethodId: methodId, reference: uniqueReference(), tickets });
  if (!result.success) throw new Error(result.error);
  return result.transactionId as string;
}

const cancel = (raffleId: string) =>
  prisma.$transaction((tx) => cancelRaffle(tx, { raffleId, reason: 'El proveedor no entregó el premio.', actor: SYSTEM_ACTOR, now: new Date() }));

/** Devolución por un pago rechazado cuyo dinero sí llegó */
async function requestedRefund() {
  const context = await setup();
  const transactionId = await pay(context.raffle.id, context.method.id, context.buyer, 2);
  actAs(context.staff);
  expect((await rejectManualPayment({ transactionId, rejectionReason: 'Monto distinto', moneyReceived: true })).success).toBe(true);
  return { ...context, transactionId, refund: await prisma.refunds.findUniqueOrThrow({ where: { transaction_id: transactionId } }) };
}

/** Paga la cuenta que está registrada en este momento */
async function payCurrent(refundId: string, input: { reference: string; receiptUrl: string }) {
  const { ready_at } = await prisma.refunds.findUniqueOrThrow({ where: { id: refundId } });
  return { ...input, accountVersion: ready_at?.toISOString() ?? '' };
}

async function uploadReceipt(admin: Person) {
  const fileName = `${randomUUID()}.png`;
  await prisma.uploads.create({ data: { owner_id: admin.id, folder: 'refund-receipts', file_name: fileName, mime_type: 'image/png', size: 10 } });
  return `/api/files/refund-receipts/${fileName}`;
}

describe('creación de devoluciones', () => {
  it('cancelar crea una devolución por pago aprobado, por lo pagado, y repetir no duplica', async () => {
    const { staff, buyer, method, raffle } = await setup();
    const other = await createUser();
    const approved = [await pay(raffle.id, method.id, buyer, 3), await pay(raffle.id, method.id, other, 1)];
    const pending = await pay(raffle.id, method.id, other, 1);
    actAs(staff);
    for (const transactionId of approved) expect((await approveManualPayment({ transactionId })).success).toBe(true);

    await cancel(raffle.id);
    const refunds = await prisma.refunds.findMany({ orderBy: { amount: 'desc' } });
    expect(refunds.map((refund) => [refund.transaction_id, refund.user_id, refund.amount, refund.status])).toEqual([
      [approved[0], buyer.id, 15, 'requested'],
      [approved[1], other.id, 5, 'requested'],
    ]);
    expect(await prisma.payment_transactions.findUniqueOrThrow({ where: { id: pending } })).toMatchObject({ status: 'pending' });

    await expect(cancel(raffle.id)).rejects.toThrow();
    expect(await prisma.$transaction((tx) => createRefund(tx, { transactionId: approved[0], reason: 'Otra vez', actor: SYSTEM_ACTOR }))).toBeNull();
    expect(await prisma.refunds.count()).toBe(2);
    expect(await prisma.email_outbox.count({ where: { user_id: buyer.id, dedupe_key: { startsWith: 'refund-created' } } })).toBe(1);
  });

  it('rechazar con dinero recibido crea la devolución; sin dinero, no; sin responder, error', async () => {
    const { staff, buyer, method, raffle } = await setup();
    const transactions = [await pay(raffle.id, method.id, buyer), await pay(raffle.id, method.id, buyer), await pay(raffle.id, method.id, buyer)];
    actAs(staff);
    const reject = (transactionId: string, moneyReceived?: boolean) => rejectManualPayment({ transactionId, rejectionReason: 'No coincide', moneyReceived: moneyReceived as boolean });
    expect((await reject(transactions[0])).error).toMatch(/dinero/);
    expect((await prisma.payment_transactions.findUniqueOrThrow({ where: { id: transactions[0] } })).status).toBe('pending');
    expect((await reject(transactions[1], false)).success).toBe(true);
    expect((await reject(transactions[2], true)).success).toBe(true);
    expect((await prisma.refunds.findMany()).map((refund) => refund.transaction_id)).toEqual([transactions[2]]);
  });

  it('aprobar en un sorteo cancelado no emite boletos ni premia al referidor y crea la devolución', async () => {
    const { staff, method, raffle } = await setup();
    const referrer = await createUser();
    const buyer = await createUser('participant', { referredBy: referrer.id });
    const transactionId = await pay(raffle.id, method.id, buyer);
    await cancel(raffle.id);
    actAs(staff);
    expect((await approveManualPayment({ transactionId })).success).toBe(true);
    expect(await prisma.raffle_entries.count()).toBe(0);
    expect(await prisma.referral_rewards.count()).toBe(0);
    expect(await prisma.refunds.findFirstOrThrow()).toMatchObject({ transaction_id: transactionId, amount: 5 });

    // Su primera compra efectiva sí premia a quien lo invitó
    const next = await createRaffle({ entry_mode: 'tickets_only' });
    const second = await pay(next.id, method.id, buyer);
    actAs(staff);
    await approveManualPayment({ transactionId: second });
    expect(await prisma.referral_rewards.count()).toBe(1);
  });

  it('cancelar mientras se aprueba no deja ningún pago sin boleto válido ni devolución', async () => {
    const { staff, buyer, method } = await setup();
    for (let i = 0; i < 10; i += 1) {
      const raffle = await createRaffle({ entry_mode: 'tickets_only' });
      const transactionId = await pay(raffle.id, method.id, buyer);
      actAs(staff);
      const [approval] = await Promise.all([approveManualPayment({ transactionId }), cancel(raffle.id)]);
      expect(approval.success).toBe(true);
      expect(await prisma.refunds.count({ where: { transaction_id: transactionId } })).toBe(1);
    }
  });
});

describe('datos bancarios', () => {
  it('solo el dueño registra su cuenta y puede corregirla hasta que se pague', async () => {
    const { admin, staff, buyer, refund } = await requestedRefund();
    for (const outsider of [admin, staff, await createUser(), null]) {
      actAs(outsider);
      expect((await submitRefundAccount(refund.id, ACCOUNT)).success).toBe(false);
    }
    actAs(buyer);
    for (const accountNumber of ['12345', '123456789012345678901', '22001234AB']) {
      expect((await submitRefundAccount(refund.id, { ...ACCOUNT, accountNumber })).success).toBe(false);
    }
    expect((await submitRefundAccount(refund.id, { ...ACCOUNT, accountType: 'otra' })).success).toBe(false);
    expect((await submitRefundAccount(refund.id, ACCOUNT)).success).toBe(true);
    expect((await submitRefundAccount(refund.id, { ...ACCOUNT, accountNumber: '9900 777-888' })).success).toBe(true);
    expect(await prisma.refunds.findFirstOrThrow()).toMatchObject({ status: 'ready', account_last4: '7888' });

    const receiptUrl = await uploadReceipt(admin);
    actAs(admin);
    expect((await markRefundPaid(refund.id, await payCurrent(refund.id, { reference: 'TRX-1', receiptUrl }))).success).toBe(true);
    actAs(buyer);
    expect((await submitRefundAccount(refund.id, ACCOUNT)).success).toBe(false);
    expect(await prisma.refunds.findFirstOrThrow()).toMatchObject({ status: 'paid', account_last4: '7888' });
  });

  it('con la cuenta suspendida se puede indicar dónde recibir la devolución, pero no comprar', async () => {
    const { buyer, method, raffle, refund } = await requestedRefund();
    await prisma.users.update({ where: { id: buyer.id }, data: { suspended_at: new Date() } });
    actAs(buyer);
    expect((await submitRefundAccount(refund.id, ACCOUNT)).success).toBe(true);
    await expect(pay(raffle.id, method.id, buyer)).rejects.toThrow(/iniciar sesión/);
  });

  it('la cuenta se guarda cifrada; staff no la ve; cada consulta del admin se audita', async () => {
    const { admin, staff, buyer, refund } = await requestedRefund();
    actAs(buyer);
    await submitRefundAccount(refund.id, ACCOUNT);
    expect(JSON.stringify(await prisma.refunds.findFirstOrThrow())).not.toContain(ACCOUNT.accountNumber);

    for (const outsider of [staff, buyer]) {
      actAs(outsider);
      const result = await revealRefundAccount(refund.id);
      expect(result.success).toBe(false);
      expect(JSON.stringify(result)).not.toContain(ACCOUNT.accountNumber);
    }
    actAs(admin);
    expect((await revealRefundAccount(refund.id)).accountNumber).toBe(ACCOUNT.accountNumber);
    await revealRefundAccount(refund.id);
    expect(await prisma.audit_logs.count({ where: { action: 'refund.reveal_account', actor_id: admin.id, entity_id: refund.id } })).toBe(2);
    expect(JSON.stringify(await prisma.audit_logs.findMany())).not.toContain(ACCOUNT.accountNumber);
  });
});

describe('pago de la devolución', () => {
  it('no registra el pago si la cuenta cambió después de consultarla, y avisa del cambio al equipo', async () => {
    const { admin, buyer, refund } = await requestedRefund();
    const receiptUrl = await uploadReceipt(admin);
    actAs(buyer);
    await submitRefundAccount(refund.id, ACCOUNT);
    actAs(admin);
    const seen = await revealRefundAccount(refund.id);
    actAs(buyer);
    await submitRefundAccount(refund.id, { ...ACCOUNT, bankName: 'Banco Guayaquil', accountNumber: '9900777888' });
    expect(await prisma.notifications.count({ where: { user_id: admin.id, title: 'Cambió la cuenta de una devolución' } })).toBe(1);

    actAs(admin);
    for (const accountVersion of [seen.accountVersion!, '', 'no-es-fecha']) {
      expect((await markRefundPaid(refund.id, { reference: 'TRX-1', receiptUrl, accountVersion })).error).toMatch(/cambió/);
    }
    expect(await prisma.refunds.findFirstOrThrow()).toMatchObject({ status: 'ready', transfer_reference: null });
    const current = await revealRefundAccount(refund.id);
    expect(current.accountNumber).toBe('9900777888');
    expect((await markRefundPaid(refund.id, { reference: 'TRX-1', receiptUrl, accountVersion: current.accountVersion! })).success).toBe(true);
  });

  it('pagar exige datos bancarios, referencia y comprobante; dos admins a la vez: un solo pago', async () => {
    const { admin, staff, buyer, refund } = await requestedRefund();
    const second = await createUser('admin');
    const receiptUrl = await uploadReceipt(admin);
    actAs(admin);
    expect((await markRefundPaid(refund.id, await payCurrent(refund.id, { reference: 'TRX-1', receiptUrl }))).error).toMatch(/datos bancarios/);
    actAs(buyer);
    await submitRefundAccount(refund.id, ACCOUNT);
    actAs(staff);
    expect((await markRefundPaid(refund.id, await payCurrent(refund.id, { reference: 'TRX-1', receiptUrl }))).success).toBe(false);
    actAs(admin);
    expect((await markRefundPaid(refund.id, await payCurrent(refund.id, { reference: '', receiptUrl }))).success).toBe(false);
    for (const invalid of ['', 'https://otro.com/a.png', `/api/files/refund-receipts/${randomUUID()}.png`]) {
      expect((await markRefundPaid(refund.id, await payCurrent(refund.id, { reference: 'TRX-1', receiptUrl: invalid }))).success).toBe(false);
    }

    const input = await payCurrent(refund.id, { reference: 'TRX-1', receiptUrl });
    const first = markRefundPaid(refund.id, input);
    actAs(second);
    const results = await Promise.all([first, markRefundPaid(refund.id, { ...input, reference: 'TRX-2' })]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(await prisma.audit_logs.count({ where: { action: 'refund.pay' } })).toBe(1);
    expect(await prisma.notifications.count({ where: { user_id: buyer.id, dedupe_key: `refund-paid:${refund.id}` } })).toBe(1);
  });

  it('descartar exige motivo, avisa y no se puede repetir ni pagar después', async () => {
    const { admin, staff, buyer, refund } = await requestedRefund();
    actAs(staff);
    expect((await dismissRefund(refund.id, 'Ya se devolvió en efectivo')).success).toBe(false);
    actAs(admin);
    expect((await dismissRefund(refund.id, '')).success).toBe(false);
    expect((await dismissRefund(refund.id, 'Ya se devolvió en efectivo')).success).toBe(true);
    expect((await dismissRefund(refund.id, 'Ya se devolvió en efectivo')).success).toBe(false);
    actAs(buyer);
    expect((await submitRefundAccount(refund.id, ACCOUNT)).success).toBe(false);
    expect(await prisma.notifications.count({ where: { user_id: buyer.id, dedupe_key: `refund-dismissed:${refund.id}` } })).toBe(1);
  });

  it('un administrador no gestiona su propia devolución, salvo que sea el único activo', async () => {
    const { admin, buyer, refund } = await requestedRefund();
    actAs(buyer);
    await submitRefundAccount(refund.id, ACCOUNT);
    await prisma.profiles.update({ where: { id: buyer.id }, data: { role: 'admin' } });
    const own = { ...buyer, role: 'admin' as const };
    const receiptUrl = await uploadReceipt(admin);
    actAs(own);
    const refused = /Es tu devolución/;
    expect((await revealRefundAccount(refund.id)).error).toMatch(refused);
    expect((await dismissRefund(refund.id, 'La cierro yo mismo')).error).toMatch(refused);
    expect((await markRefundPaid(refund.id, await payCurrent(refund.id, { reference: 'TRX-1', receiptUrl }))).error).toMatch(refused);
    await prisma.users.update({ where: { id: admin.id }, data: { suspended_at: new Date() } });
    expect((await markRefundPaid(refund.id, await payCurrent(refund.id, { reference: 'TRX-1', receiptUrl }))).success).toBe(true);
  });

  it('un usuario no abre el comprobante de devolución de otro', async () => {
    const { admin, staff, buyer, refund } = await requestedRefund();
    const receiptUrl = await uploadReceipt(admin);
    const fileName = receiptUrl.split('/').pop()!;
    const file = path.join(UPLOADS_DIR, 'refund-receipts', fileName);
    const open = async (user: Person | null) => {
      actAs(user);
      return (await GET(new Request('http://localhost'), { params: Promise.resolve({ path: ['refund-receipts', fileName] }) })).status;
    };
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'x');
    try {
      expect(await open(buyer)).toBe(404); // todavía no pertenece a su devolución
      await prisma.refunds.update({ where: { id: refund.id }, data: { status: 'paid', receipt_url: receiptUrl } });
      expect(await open(buyer)).toBe(200);
      expect(await open(admin)).toBe(200);
      for (const outsider of [staff, await createUser(), null]) expect(await open(outsider)).toBe(404);
    } finally {
      await unlink(file);
    }
  });
});

describe('recordatorios y reportes', () => {
  it('recuerda a los 3 y 10 días y luego alerta al equipo', async () => {
    const { admin, buyer, refund } = await requestedRefund();
    const counts = async (days: number) => {
      const now = new Date(refund.created_at.getTime() + days * DAY);
      await Promise.all([remindMissingAccounts(now), remindMissingAccounts(now)]);
      return Promise.all([buyer, admin].map((user) => prisma.notifications.count({ where: { user_id: user.id, dedupe_key: { startsWith: 'refund-account' } } })));
    };
    expect(await counts(2.9)).toEqual([0, 0]);
    expect(await counts(3)).toEqual([1, 0]);
    expect(await counts(9)).toEqual([1, 0]);
    expect(await counts(10)).toEqual([2, 0]);
    expect(await counts(14)).toEqual([2, 1]);
    expect(await counts(60)).toEqual([2, 1]);
    expect((await prisma.refunds.findFirstOrThrow()).status).toBe('requested');
  });

  it('no recuerda a quien ya dio su cuenta', async () => {
    const { buyer, refund } = await requestedRefund();
    actAs(buyer);
    await submitRefundAccount(refund.id, ACCOUNT);
    await remindMissingAccounts(new Date(refund.created_at.getTime() + 20 * DAY));
    expect((await prisma.refunds.findFirstOrThrow()).reminders_sent).toBe(0);
  });

  it('el dinero que entró y se devolvió deja el neto en cero', async () => {
    const { admin, buyer, refund } = await requestedRefund();
    const month = async () => (await loadMonthlyReport()).at(-1)!;
    expect(await month()).toMatchObject({ received: 10, refunded: 0, net: 10 });
    actAs(buyer);
    await submitRefundAccount(refund.id, ACCOUNT);
    const receiptUrl = await uploadReceipt(admin);
    actAs(admin);
    await markRefundPaid(refund.id, await payCurrent(refund.id, { reference: 'TRX-1', receiptUrl }));
    expect(await month()).toMatchObject({ received: 10, refunded: 10, net: 0 });
  });
});
