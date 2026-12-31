'use client';

import { useState } from 'react';
import { CheckCircle2, Download, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { verifyDraw, type DrawVerification } from '../../lib/raffle/draw-algorithm';
import { Button } from '../ui/kit';

type Props = {
  seed: string;
  commitment: string;
  entriesHash: string;
  tickets: string[];
  /** Ganadores y suplentes, según el orden en que los eligió el algoritmo */
  winningTickets: string[];
  drawOrders: number[];
  algorithm: string;
  /** Boletos que se saltaron por ser de quien ya perdió ese puesto */
  skippedTickets: string[];
  raffleTitle: string;
};

/** Repite el cálculo del sorteo en el navegador del visitante, sin depender del servidor */
export function DrawVerifier({ seed, commitment, entriesHash, tickets, winningTickets, drawOrders, algorithm, skippedTickets, raffleTitle }: Props) {
  const [result, setResult] = useState<DrawVerification | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    setRunning(true);
    setFailed(false);
    setResult(null);
    try {
      setResult(await verifyDraw({ seed, commitment, entriesHash, ticketNumbers: tickets, winningTickets, drawOrders, algorithm, skippedTickets }));
    } catch {
      setFailed(true);
    } finally {
      setRunning(false);
    }
  };

  const download = () => {
    const content = [
      `Sorteo: ${raffleTitle}`,
      `Algoritmo: ${algorithm}`,
      `Semilla: ${seed}`,
      `Compromiso (SHA-256 de la semilla): ${commitment}`,
      `Huella de boletos (SHA-256): ${entriesHash}`,
      `Ganadores y suplentes (orden: boleto): ${winningTickets.map((ticket, index) => `${drawOrders[index]}: ${ticket}`).join(', ')}`,
      ...(skippedTickets.length > 0 ? [`Boletos saltados, de quien ya perdió ese puesto: ${skippedTickets.join(', ')}`] : []),
      '',
      'Boletos participantes (ordenados):',
      ...tickets,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sorteo-verificacion.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  const checks = result
    ? [
        { ok: result.commitmentMatches, label: 'La semilla revelada coincide con el compromiso publicado al cierre' },
        { ok: result.entriesHashMatches, label: 'La lista de boletos es la misma que se fijó al cierre' },
        { ok: result.winnersMatch, label: 'Los ganadores y suplentes coinciden con los que produce el algoritmo' },
      ]
    : [];
  const allOk = checks.length > 0 && checks.every((check) => check.ok);

  return (
    <div>
      <div className="flex flex-wrap gap-3">
        <Button onClick={run} disabled={running} className="h-16 px-8 text-lg [&_svg]:size-6">
          {running ? <Loader2 className="animate-spin" aria-hidden /> : <ShieldCheck aria-hidden />}
          {running ? 'Verificando…' : 'Verificar en mi navegador'}
        </Button>
        <Button variant="secondary" onClick={download} className="h-16 px-8 text-lg [&_svg]:size-6">
          <Download aria-hidden /> Descargar datos
        </Button>
      </div>

      <div className={failed || result ? 'verifier-result' : undefined}>
        {/* Siempre presente: así el lector de pantalla anuncia el veredicto al llegar, sin leer toda la tabla */}
        <div aria-live="polite">
          {failed && <p>Tu navegador no pudo hacer el cálculo. Prueba con otro o descarga los datos.</p>}
          {result && (
            <p className="verifier-verdict" data-ok={allOk}>
              {allOk ? <CheckCircle2 aria-hidden /> : <XCircle aria-hidden />} {allOk ? 'Resultado verificado' : 'La verificación falló'}
            </p>
          )}
        </div>
        {result && (
          <>
            <p className="mt-2 text-lg">
              {allOk
                ? `Tu navegador obtuvo los mismos boletos: ${result.recomputedWinners.join(', ')}.${result.skippedTickets.length > 0 ? ` Se saltaron: ${result.skippedTickets.join(', ')}.` : ''}`
                : 'Los datos publicados no coinciden. Escríbenos para revisarlo.'}
            </p>
            <table>
              <thead>
                <tr><th scope="col">Orden</th><th scope="col">Publicado</th><th scope="col">Tu navegador</th></tr>
              </thead>
              <tbody>
                {winningTickets.map((ticket, index) => (
                  <tr key={drawOrders[index]}>
                    <th scope="row">{drawOrders[index]}.º</th>
                    <td className="ticket-number">{ticket}</td>
                    <td className="ticket-number">{result.recomputedWinners[index] ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="space-y-3">
              {checks.map((check) => (
                <li key={check.label} className="flex items-start gap-3">
                  {check.ok ? (
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[color:var(--success)]" aria-label="Correcto" />
                  ) : (
                    <XCircle className="mt-0.5 size-5 shrink-0 text-[color:var(--danger)]" aria-label="No coincide" />
                  )}
                  <span>{check.label}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
