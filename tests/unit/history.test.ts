import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PERMISSIONS } from '../../src/lib/auth/roles';
import { AUDIT_ACTIONS, describeAudit } from '../../src/lib/ops/history';

const say = (action: string, data: unknown = null, name: string | null = 'Ana Vera', actor_role = 'admin') => describeAudit({ action, data, actor_role }, name);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? sources(file) : /\.tsx?$/.test(entry.name) ? [readFileSync(file, 'utf8')] : [];
  });
}

describe('describeAudit', () => {
  it('dice quién y qué pasó, también cuando fue el sistema', () => {
    expect(say('raffle.postpone', null, null, 'system')).toBe('El sistema postergó el sorteo');
    expect(say('raffle.pause', { reason: 'Revisión del premio' })).toBe('Ana Vera pausó el sorteo: Revisión del premio');
    expect(say('payment.reject', { reason: 'Monto distinto', money_received: true })).toBe('Ana Vera rechazó un pago: Monto distinto (el dinero sí llegó)');
    expect(say('payment.approve', null, null)).toBe('Una cuenta eliminada aprobó un pago');
  });

  it('distingue publicar de volver a borrador y nombra lo editado', () => {
    expect(say('raffle.status_change', { from: 'draft', to: 'active' })).toBe('Ana Vera publicó el sorteo');
    expect(say('raffle.status_change', { from: 'active', to: 'draft' })).toBe('Ana Vera devolvió el sorteo a borrador');
    expect(say('raffle.update', { changes: { title: {}, draw_date: {} } })).toBe('Ana Vera editó el sorteo: título, fecha del sorteo');
    expect(say('raffle.update', { changes: {} })).toBe('Ana Vera editó el sorteo');
  });

  it('tolera datos antiguos o inesperados', () => {
    expect(say('raffle.update', 'texto')).toBe('Ana Vera editó el sorteo');
    expect(say('algo.viejo')).toBe('Ana Vera: algo.viejo');
  });

  it('toda acción que registra el sistema tiene frase propia', () => {
    const areas = 'auth|user|payment|payment_method|plan|discount|raffle|winner|refund|live_event|settings|referral|mail';
    const used = new Set(sources('src').flatMap((code) => Array.from(code.matchAll(new RegExp(`'((?:${areas})\\.[a-z_]+)'`, 'g')), (match) => match[1])));
    const missing = Array.from(used).filter((action) => !(action in PERMISSIONS) && !(action in AUDIT_ACTIONS));
    expect(used.size).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });
});
