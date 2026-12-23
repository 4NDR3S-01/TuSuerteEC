import { describe, expect, it } from 'vitest';
import { isLiveOver, pollInterval } from '../../src/lib/raffle/live';

describe('consulta del sorteo en vivo', () => {
  it('consulta cada 30 s y, desde dos minutos antes, cada 3 s', () => {
    expect(pollInterval(120_001)).toBe(30_000);
    expect(pollInterval(120_000)).toBe(3_000);
    expect(pollInterval(0)).toBe(3_000);
    expect(pollInterval(-60_000)).toBe(3_000);
    expect(pollInterval(Infinity)).toBe(30_000);
  });

  it('termina al sortear o cancelar', () => {
    expect(['active', 'verifying', 'closed', 'drawn', 'completed', 'canceled'].filter(isLiveOver)).toEqual(['drawn', 'completed', 'canceled']);
  });
});
