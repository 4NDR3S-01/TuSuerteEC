'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { updateReferralSettings } from '../../lib/actions/admin-marketing';
import { formatPrice, plural } from '../../lib/format';
import { chooseRewards, totalOf } from '../../lib/marketing/rewards';
import { parseCents } from '../../lib/payments/money';
import type { ReferralSettings } from '../../lib/settings';
import { useToast } from '../../hooks/use-toast';
import { Button, Field, Input } from '../ui/kit';
import { ConfirmPassword } from './confirm-password';

type NumberKey = Exclude<keyof ReferralSettings, 'enabled'>;
const MONEY: NumberKey[] = ['minPaymentCents', 'capCents'];

const GROUPS: Array<{ title: string; fields: Array<{ key: NumberKey; label: string; hint?: string }> }> = [
  { title: 'Lo que gana cada persona', fields: [
    { key: 'percent', label: 'Quien invita (%)' },
    { key: 'friendPercent', label: 'La persona invitada (%)', hint: 'En su primera compra. 0 para no dar nada.' },
    { key: 'minPaymentCents', label: 'Pago mínimo de la persona invitada ($)', hint: 'Si paga menos, no hay premio para quien invita.' },
  ] },
  { title: 'Límites', fields: [
    { key: 'capPercent', label: 'Tope por compra (%)' },
    { key: 'capCents', label: 'Tope por compra ($)', hint: 'Se aplica el menor de los dos topes.' },
    { key: 'monthlyLimit', label: 'Premios por persona al mes' },
    { key: 'validityDays', label: 'Vigencia de cada descuento (días)' },
  ] },
];

/** Reglas de «Invita y gana» con un simulador que usa el mismo cálculo que las compras */
export function ReferralProgram({ settings }: { settings: ReferralSettings }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [form, setForm] = useState(() =>
    Object.fromEntries(GROUPS.flatMap((group) => group.fields).map(({ key }) => [key, MONEY.includes(key) ? (settings[key] / 100).toString().replace('.', ',') : String(settings[key])])) as Record<NumberKey, string>);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [purchase, setPurchase] = useState('20');
  const [stacked, setStacked] = useState('3');

  const value = (key: NumberKey) => (MONEY.includes(key) ? parseCents(form[key]) ?? NaN : form[key].trim() === '' ? NaN : Number(form[key]));
  const draft = { enabled, ...Object.fromEntries((Object.keys(form) as NumberKey[]).map((key) => [key, value(key)])) } as ReferralSettings;
  const complete = (Object.keys(form) as NumberKey[]).every((key) => Number.isInteger(draft[key]));

  const purchaseCents = parseCents(purchase) ?? 0;
  const count = Math.max(0, Math.min(20, Math.floor(Number(stacked) || 0)));
  const owned = Array.from({ length: count }, (_, index) => ({ id: String(index).padStart(2, '0'), percent: draft.percent, validUntil: null, source: 'referral' }));
  const used = complete ? chooseRewards(owned, purchaseCents, draft) : [];
  const off = totalOf(used);
  const worst = complete ? Math.min(Math.floor((purchaseCents * draft.capPercent) / 100), draft.capCents) : 0;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!complete) return setError('Revisa los números: sin letras, y los montos con hasta dos decimales.');
    setBusy(true);
    const result = await updateReferralSettings(draft, password).catch(() => ({ success: false, error: 'No hay conexión. Vuelve a intentarlo.' }));
    setBusy(false);
    if (!result.success) return setError(result.error ?? 'No se pudo guardar.');
    setPassword('');
    showToast({ type: 'success', description: 'Programa guardado. Vale para las compras y los premios nuevos.' });
    router.refresh();
  };

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <form onSubmit={save} className="space-y-8" noValidate>
        <label className="flex min-h-11 items-center gap-3 font-semibold">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} className="size-5 accent-[color:var(--accent)]" />
          Programa activo
        </label>
        {GROUPS.map((group) => (
          <fieldset key={group.title}>
            <legend className="mb-3 text-lg font-bold">{group.title}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {group.fields.map(({ key, label, hint }) => (
                <Field key={key} label={label} htmlFor={`ref-${key}`} hint={hint}>
                  <Input id={`ref-${key}`} inputMode={MONEY.includes(key) ? 'decimal' : 'numeric'} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
                </Field>
              ))}
            </div>
          </fieldset>
        ))}
        <p className="text-sm text-[color:var(--muted-foreground)]">Los descuentos ya entregados conservan su porcentaje y su vencimiento. El tope nuevo se aplica desde la próxima compra.</p>
        <div className="max-w-sm"><ConfirmPassword id="ref-password" value={password} onChange={setPassword} /></div>
        {error && <p role="alert" className="font-medium text-[color:var(--danger)]">{error}</p>}
        <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden />} Guardar programa</Button>
      </form>

      <section aria-label="Simulador" className="h-fit space-y-4 rounded-2xl bg-[color:var(--muted)]/60 p-5 lg:sticky lg:top-24">
        <h2 className="text-lg font-bold">Simulador</h2>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Compra ($)" htmlFor="sim-purchase"><Input id="sim-purchase" inputMode="decimal" value={purchase} onChange={(event) => setPurchase(event.target.value)} /></Field>
          <Field label="Descuentos que tiene" htmlFor="sim-count"><Input id="sim-count" inputMode="numeric" value={stacked} onChange={(event) => setStacked(event.target.value)} /></Field>
        </div>
        <dl aria-live="polite" className="divide-y divide-[color:var(--border)]">
          {[
            ['Descuento', off > 0 ? `−${formatPrice(off / 100)}` : formatPrice(0)],
            ['Paga', formatPrice((purchaseCents - off) / 100)],
            ['Usa', `${used.length} de ${plural(count, 'descuento')}`],
            ['Lo máximo que puedes dejar de ganar en esta compra', formatPrice(worst / 100)],
          ].map(([label, text]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
              <dt className="text-sm text-[color:var(--muted-foreground)]">{label}</dt>
              <dd className="font-bold tabular-nums">{text}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-[color:var(--muted-foreground)]">El dinero descontado no cuenta para la meta del sorteo: si no se llega a la meta de dinero, el sorteo no se realiza.</p>
      </section>
    </div>
  );
}
