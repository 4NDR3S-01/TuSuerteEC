import { describe, expect, it } from 'vitest';
import { raffleStage, type StageInput } from '../../src/lib/raffle/stage';

const NOW = new Date('2026-12-22T15:00:00Z'); // 10:00 en Ecuador
const inDays = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

const base: StageInput = {
  status: 'active', endDate: inDays(3), drawDate: inDays(5), pausedAt: null, pauseReason: null,
  postponedCount: 0, cancelReason: null, pendingPayments: 0, winners: [],
};
const stage = (overrides: Partial<StageInput>, audience: 'team' | 'public' = 'team') => raffleStage({ ...base, ...overrides }, NOW, audience);

describe('Etapa de un sorteo', () => {
  it('un borrador espera a que lo publiquen', () => {
    const info = stage({ status: 'draft' });
    expect(info).toMatchObject({ current: 'draft', done: [], next: null });
    expect(info.now).toContain('Falta publicarlo');
  });

  it('durante la venta dice cuándo cierra sola', () => {
    const info = stage({});
    expect(info).toMatchObject({ current: 'sale', done: ['draft'] });
    expect(info.now).toContain('Se venden boletos');
    expect(info.next).toContain('La venta cierra sola');
    expect(info.next).toContain('25 de diciembre de 2026, 10:00');
  });

  it('con el cierre vencido avisa que pasará a revisión', () => {
    const info = stage({ endDate: inDays(-1) });
    expect(info.now).toContain('La venta terminó');
    expect(info.next).toContain('pasará a revisión');
  });

  it('en revisión el equipo ve cuántos pagos faltan', () => {
    const info = stage({ status: 'verifying', pendingPayments: 2 });
    expect(info).toMatchObject({ current: 'review', done: ['draft', 'sale'] });
    expect(info.now).toContain('Faltan 2 pagos por revisar');
    expect(info.next).toContain('Al terminar');
    expect(stage({ status: 'verifying', pendingPayments: 1 }).now).toContain('Falta 1 pago por revisar');
  });

  it('el público no ve cantidades de pagos', () => {
    const info = stage({ status: 'verifying', pendingPayments: 7 }, 'public');
    expect(info.now).toContain('Verificamos los últimos pagos');
    expect(JSON.stringify(info)).not.toContain('7');
  });

  it('cerrado anuncia el sorteo automático', () => {
    const info = stage({ status: 'closed' });
    expect(info.current).toBe('draw');
    expect(info.now).toContain('Cerrado');
    expect(info.next).toContain('Se sortea solo');
    expect(info.next).toContain('27 de diciembre de 2026');
  });

  it('sorteado espera la aceptación y nombra el plazo', () => {
    const info = stage({ status: 'drawn', winners: [{ status: 'pending_contact', claimDeadline: inDays(7) }, { status: 'accepted', claimDeadline: null }] });
    expect(info.current).toBe('acceptance');
    expect(info.now).toContain('Falta que acepte 1 ganador');
    expect(info.next).toContain('suplente');
    expect(info.next).toContain('29 de diciembre de 2026');
  });

  it('con todos los premios aceptados queda entregar', () => {
    const info = stage({ status: 'drawn', winners: [{ status: 'accepted', claimDeadline: null }] });
    expect(info.current).toBe('delivery');
    expect(info.now).toContain('Falta entregar 1 premio');
    expect(info.next).toContain('finalizará');
  });

  it('finalizado tiene todas las etapas cumplidas', () => {
    const info = stage({ status: 'completed' });
    expect(info).toMatchObject({ current: 'delivery', next: null });
    expect(info.done).toHaveLength(6);
    expect(info.now).toContain('Finalizado');
  });

  it('si nadie recibió el premio no dice que se entregó', () => {
    for (const status of ['drawn', 'completed']) expect(stage({ status, winners: [] }).now, status).not.toMatch(/entregaron/);
  });

  it('cancelado muestra el motivo', () => {
    const info = stage({ status: 'canceled', cancelReason: 'No se alcanzó la meta' });
    expect(info).toMatchObject({ current: null, next: null });
    expect(info.now).toContain('Cancelado');
    expect(info.notice?.text).toContain('No se alcanzó la meta');
  });

  it('en pausa no promete un siguiente paso', () => {
    const info = stage({ pausedAt: NOW, pauseReason: 'Error en el premio' });
    expect(info.next).toBeNull();
    expect(info.notice).toMatchObject({ tone: 'danger' });
    expect(info.notice?.text).toContain('Error en el premio');
  });

  it('avisa si ya se postergó', () => {
    expect(stage({ postponedCount: 1 }).notice?.text).toContain('Postergado una vez');
  });

  it('un sorteo antiguo sin fechas no muestra textos rotos', () => {
    for (const status of ['draft', 'active', 'verifying', 'closed', 'drawn', 'completed', 'canceled', 'otro']) {
      const info = stage({ status, endDate: null, drawDate: null, winners: [{ status: 'contacted', claimDeadline: null }] });
      expect(JSON.stringify([info.now, info.next ?? '', info.notice?.text ?? ''])).not.toMatch(/Invalid|NaN|null|undefined|Por definir/);
    }
  });
});
