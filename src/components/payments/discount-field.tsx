'use client';

import { useState } from 'react';
import { Loader2, Tag, X } from 'lucide-react';
import { formatPrice } from '../../lib/format';
import { chooseRewards, computeDiscountCents, discountName, totalOf, type DiscountCap, type Reward } from '../../lib/marketing/rewards';
import { Button, Input } from '../ui/kit';

/** Descuentos ganados de la persona y el tope que tienen juntos */
export type MyDiscounts = { rewards: Reward[]; cap: DiscountCap };
type Promo = { id: string; code: string; discount_type: string; value: number };
export type CodeCheck = { success: boolean; error?: string; promo?: Promo };

/** Descuentos de una compra. Calcula lo mismo que el servidor, que es quien decide al registrarla. */
export function useDiscounts({ subtotalCents, mine }: { subtotalCents: number; mine: MyDiscounts }) {
  const [promo, setPromo] = useState<Promo | null>(null);
  const [useRewards, setUseRewards] = useState(true);
  const earned = useRewards ? chooseRewards(mine.rewards, subtotalCents, mine.cap) : [];
  const promoLine = promo && { codeId: promo.id, cents: computeDiscountCents(promo, subtotalCents) };
  const lines = promoLine && promoLine.cents >= totalOf(earned) ? [promoLine] : earned;
  const cents = totalOf(lines);
  const capped = lines.length > 0 && lines === earned && cents < lines.reduce((sum, line) => sum + computeDiscountCents({ discount_type: 'percent', value: mine.rewards.find((reward) => reward.id === line.codeId)!.percent }, subtotalCents), 0);
  return {
    promo, setPromo, useRewards, setUseRewards, lines, cents, capped,
    totalCents: subtotalCents - cents,
    /** El código no se gasta si los descuentos ganados dan más */
    input: { discountCode: promo && lines[0]?.codeId === promo.id ? promo.code : undefined, useRewards },
  };
}

type Props = { id: string; mine: MyDiscounts; discounts: ReturnType<typeof useDiscounts>; check: (code: string) => Promise<CodeCheck> };

export function DiscountField({ id, mine, discounts, check }: Props) {
  const { promo, setPromo, useRewards, setUseRewards, lines } = discounts;
  const [text, setText] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const used = lines.filter((line) => mine.rewards.some((reward) => reward.id === line.codeId)).length;
  const kept = mine.rewards.length - used;
  const promoWins = promo !== null && lines[0]?.codeId === promo.id;

  const apply = async () => {
    setError(null);
    setChecking(true);
    const result = await check(text).catch((): CodeCheck => ({ success: false, error: 'No hay conexión. Vuelve a intentarlo.' }));
    setChecking(false);
    if (!result.success || !result.promo) return setError(result.error ?? 'Código no válido.');
    setPromo(result.promo);
    setText('');
  };

  return (
    <div className="space-y-3">
      {mine.rewards.length > 0 && (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[color:var(--success)]/30 bg-[color:var(--success-soft)] p-3 text-sm">
          <input type="checkbox" checked={useRewards} onChange={(event) => setUseRewards(event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[color:var(--success)]" />
          <span>
            <span className="block font-semibold">Usar mis descuentos ({mine.rewards.length})</span>
            <span className="text-[color:var(--muted-foreground)]">
              {!useRewards ? 'Los guardas para otra compra.'
                : promoWins ? 'Tu código descuenta más, así que los guardamos para otra compra.'
                  : kept > 0 ? `En esta compra se ${used === 1 ? 'usa' : 'usan'} ${used}. ${kept === 1 ? 'Guardas 1' : `Guardas ${kept}`} para otra.`
                    : `Se ${used === 1 ? 'usa 1' : `usan ${used}`} en esta compra.`}
            </span>
          </span>
        </label>
      )}

      <div className="space-y-2">
        <label htmlFor={id} className="text-sm font-semibold">Código de descuento <span className="font-normal text-[color:var(--muted-foreground)]">(opcional)</span></label>
        {promo ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--border)] px-3 py-1 text-sm">
            <span className="flex min-w-0 items-center gap-2 font-semibold [overflow-wrap:anywhere]">
              <Tag className="size-4 shrink-0" aria-hidden /> {promo.code} · {promo.discount_type === 'percent' ? `${promo.value} %` : formatPrice(promo.value)}
            </span>
            <button type="button" onClick={() => setPromo(null)} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-[color:var(--muted)]" aria-label="Quitar código">
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Input id={id} value={text} onChange={(event) => setText(event.target.value.toUpperCase())} placeholder="CÓDIGO" maxLength={40} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
            <Button variant="secondary" onClick={apply} disabled={checking || !text.trim()}>{checking && <Loader2 className="animate-spin" aria-hidden />} Aplicar</Button>
          </div>
        )}
        {promo && !promoWins && <p className="text-sm">Tus descuentos dan más que este código y no se suman con él. Usamos tus descuentos.</p>}
        {error && <p id={`${id}-error`} role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
      </div>
    </div>
  );
}

/** Una fila por descuento, para el resumen de la compra */
export function DiscountRows({ mine, discounts, currency }: { mine: MyDiscounts; discounts: ReturnType<typeof useDiscounts>; currency?: string }) {
  return (
    <>
      {discounts.lines.map((line) => {
        const reward = mine.rewards.find((item) => item.id === line.codeId);
        const name = discountName({ source: reward?.source ?? 'admin', code: discounts.promo?.code ?? '' });
        return (
          <div key={line.codeId} className="flex justify-between gap-3 text-[color:var(--success)]">
            <dt>{name}{reward && ` (${reward.percent} %)`}</dt>
            <dd className="tabular-nums">−{formatPrice(line.cents / 100, currency)}</dd>
          </div>
        );
      })}
      {discounts.capped && (
        <p className="text-xs text-[color:var(--muted-foreground)]">Llegaste al tope: {mine.cap.capPercent} % o {formatPrice(mine.cap.capCents / 100)} por compra, lo que sea menor.</p>
      )}
    </>
  );
}
