'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, Gem, Pencil, Plus, Power, Star, Trash2, } from 'lucide-react';
import { createPlan, deletePlan, duplicatePlan, setPlanActive, setPlanFeatured, updatePlan, type PlanInput } from '../../lib/actions/admin';
import { useToast } from '../../hooks/use-toast';
import { orOffline } from '../../lib/offline';
import { formatPrice } from '../../lib/raffle/labels';
import { Badge, Button, Card, EmptyState, Field, Input, SectionHeader, inputStyles } from '../ui/kit';
import { Dialog } from '../ui/dialog';
import { plural } from '@/lib/format';

type Plan = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  interval: string;
  benefits: unknown;
  max_concurrent_raffles: number | null;
  show_raffles_limit: boolean;
  raffles_limit_message: string | null;
  is_active: boolean;
  is_featured: boolean;
  _count?: { subscriptions: number };
};

type FormState = { name: string; description: string; price: string; interval: string; benefits: string; max_concurrent_raffles: string; is_active: boolean };

const EMPTY: FormState = { name: '', description: '', price: '', interval: 'month', benefits: '', max_concurrent_raffles: '', is_active: true };

function toForm(plan: Plan): FormState {
  return {
    name: plan.name,
    description: plan.description ?? '',
    price: String(plan.price),
    interval: plan.interval,
    benefits: Array.isArray(plan.benefits) ? (plan.benefits as string[]).join('\n') : '',
    max_concurrent_raffles: plan.max_concurrent_raffles ? String(plan.max_concurrent_raffles) : '',
    is_active: plan.is_active,
  };
}

function toInput(form: FormState): PlanInput {
  return {
    name: form.name,
    description: form.description || null,
    price: Number(form.price),
    currency: 'USD',
    interval: form.interval,
    benefits: form.benefits.split('\n').map((line) => line.trim()).filter(Boolean),
    max_concurrent_raffles: form.max_concurrent_raffles ? Number(form.max_concurrent_raffles) : null,
    is_active: form.is_active,
  };
}

export function PlansTable({ initialPlans }: { initialPlans: Plan[] }) {
  const router = useRouter();
  const { showToast } = useToast();
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Plan | null>(null);
  /** Plan que pasará a ser el destacado en lugar de otro */
  const [confirmFeatured, setConfirmFeatured] = useState<Plan | null>(null);
  const [confirmOff, setConfirmOff] = useState<Plan | null>(null);
  const featuredNow = initialPlans.find((plan) => plan.is_featured);

  const run = async (key: string, fn: () => Promise<{ error: string | null }>, message: string) => {
    setBusy(key);
    const result = await orOffline(fn());
    setBusy(null);
    if (result.error) {
      showToast({ type: 'error', description: result.error });
      return false;
    }
    showToast({ type: 'success', description: message });
    router.refresh();
    return true;
  };

  const open = (plan: Plan | 'new') => {
    setEditing(plan);
    setForm(plan === 'new' ? EMPTY : toForm(plan));
    setError(null);
  };

  const save = async () => {
    setBusy('save');
    setError(null);
    const editingPlan = editing && editing !== 'new' ? editing : null;
    const result = await orOffline(editingPlan ? updatePlan(editingPlan.id, toInput(form)) : createPlan(toInput(form)));
    setBusy(null);
    if (result.error) return setError(result.error);
    showToast({ type: 'success', description: editingPlan ? 'Plan actualizado.' : 'Plan creado.' });
    setEditing(null);
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        as="h1"
        title="Planes"
        description="Los cambios de precio aplican a nuevas compras; las suscripciones vigentes no cambian."
        action={<Button onClick={() => open('new')}><Plus aria-hidden /> Nuevo plan</Button>}
      />

      {initialPlans.length === 0 ? (
        <EmptyState icon={Gem} title="Aún no hay planes" description="Crea un plan para que los participantes se suscriban." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {initialPlans.map((plan) => {
            const benefits = Array.isArray(plan.benefits) ? (plan.benefits as string[]) : [];
            return (
              <Card key={plan.id} className={`flex flex-col p-5 ${plan.is_active ? '' : 'opacity-75'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={plan.is_active ? 'success' : 'neutral'}>{plan.is_active ? 'Activo' : 'Inactivo'}</Badge>
                  {plan.is_featured && <Badge tone="accent"><Star aria-hidden /> Destacado</Badge>}
                  {plan._count && <Badge>{plural(plan._count.subscriptions, 'suscripción', 'suscripciones')}</Badge>}
                </div>
                <h2 className="mt-3 text-lg font-bold">{plan.name}</h2>
                <p className="text-2xl font-extrabold tabular-nums">
                  {formatPrice(plan.price, plan.currency)} <span className="text-sm font-normal text-[color:var(--muted-foreground)]">/ {plan.interval === 'year' ? 'año' : 'mes'}</span>
                </p>
                {plan.description && <p className="mt-1 text-sm text-[color:var(--muted-foreground)]">{plan.description}</p>}
                <ul className="mt-3 flex-1 list-disc space-y-1 pl-5 text-sm text-[color:var(--muted-foreground)]">
                  {benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}
                  <li>{plan.max_concurrent_raffles ? `Hasta ${plan.max_concurrent_raffles} sorteos simultáneos` : 'Sin límite de sorteos simultáneos'}</li>
                </ul>
                <div className="-mx-2 mt-4 flex flex-wrap border-t border-[color:var(--border)] pt-3">
                  <Button size="sm" variant="ghost" className="px-2" onClick={() => open(plan)}><Pencil aria-hidden /> Editar</Button>
                  <Button size="sm" variant="ghost" className="px-2" disabled={busy === plan.id} onClick={() => (plan.is_active ? setConfirmOff(plan) : run(plan.id, () => setPlanActive(plan.id, true), 'Plan activado.'))}>
                    <Power aria-hidden /> {plan.is_active ? 'Desactivar' : 'Activar'}
                  </Button>
                  <Button size="sm" variant="ghost" className="px-2" disabled={busy === plan.id} onClick={() => !plan.is_featured && featuredNow ? setConfirmFeatured(plan) : run(plan.id, () => setPlanFeatured(plan.id, !plan.is_featured), plan.is_featured ? 'Ya no es destacado.' : 'Plan destacado.')} aria-label={plan.is_featured ? 'Quitar destacado' : 'Destacar'}>
                    <Star aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" className="px-2" disabled={busy === plan.id} onClick={() => run(plan.id, () => duplicatePlan(plan.id), 'Plan duplicado (inactivo).')} aria-label={`Duplicar ${plan.name}`}>
                    <Copy aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" className="px-2" onClick={() => setConfirmDelete(plan)} aria-label={`Eliminar ${plan.name}`}>
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {confirmFeatured && (
        <Dialog title="Ya hay un plan destacado" cta="Reemplazar" busy={busy === 'featured'} onClose={() => setConfirmFeatured(null)} onSubmit={async () => { if (await run('featured', () => setPlanFeatured(confirmFeatured.id, true), 'Plan destacado.')) setConfirmFeatured(null); }}>
          <p className="text-sm">Ahora es «{featuredNow?.name}» y solo puede haber uno. ¿Quieres que «{confirmFeatured.name}» ocupe su lugar?</p>
        </Dialog>
      )}

      {confirmOff && (
        <Dialog title={`Desactivar ${confirmOff.name}`} cta="Desactivar el plan" busy={busy === 'off'} onClose={() => setConfirmOff(null)} onSubmit={async () => { if (await run('off', () => setPlanActive(confirmOff.id, false), 'Plan desactivado.')) setConfirmOff(null); }}>
          <p className="text-sm text-[color:var(--muted-foreground)]">Nadie más podrá comprarlo. Quienes ya lo tienen lo conservan hasta que venza.{confirmOff.is_featured && ' También dejará de ser el plan destacado.'}</p>
        </Dialog>
      )}

      {confirmDelete && (
        <Dialog title={`Eliminar ${confirmDelete.name}`} cta="Eliminar el plan" danger busy={busy === 'delete'} onClose={() => setConfirmDelete(null)} onSubmit={async () => { if (await run('delete', () => deletePlan(confirmDelete.id), 'Plan eliminado.')) setConfirmDelete(null); }}>
          <p className="text-sm text-[color:var(--muted-foreground)]">Solo se pueden eliminar planes sin suscripciones ni pagos. Si tiene historial, desactívalo.</p>
        </Dialog>
      )}

      {editing && (
        <Dialog side title={editing === 'new' ? 'Nuevo plan' : 'Editar plan'} cta={editing === 'new' ? 'Crear plan' : 'Guardar cambios'} busy={busy === 'save'} error={error} onClose={() => setEditing(null)} onSubmit={save}>
          <div className="space-y-4">
              <Field label="Nombre" htmlFor="pl-name" required>
                <Input id="pl-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} />
              </Field>
              <Field label="Descripción" htmlFor="pl-desc">
                <Input id="pl-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={500} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Precio (USD)" htmlFor="pl-price" required>
                  <Input id="pl-price" type="number" min={0.01} step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
                </Field>
                <Field label="Período" htmlFor="pl-interval">
                  <select id="pl-interval" className={inputStyles} value={form.interval} onChange={(e) => setForm({ ...form, interval: e.target.value })}>
                    <option value="month">Mensual</option>
                    <option value="year">Anual</option>
                  </select>
                </Field>
              </div>
              <Field label="Sorteos simultáneos" htmlFor="pl-max" hint="Vacío = sin límite">
                <Input id="pl-max" type="number" min={1} value={form.max_concurrent_raffles} onChange={(e) => setForm({ ...form, max_concurrent_raffles: e.target.value })} />
              </Field>
              <Field label="Beneficios" htmlFor="pl-benefits" hint="Uno por línea. Escribe solo lo que el plan realmente incluye.">
                <textarea id="pl-benefits" rows={4} className={inputStyles} value={form.benefits} onChange={(e) => setForm({ ...form, benefits: e.target.value })} />
              </Field>
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} className="size-4 accent-[color:var(--accent)]" />
                Disponible para suscribirse
              </label>
            </div>
        </Dialog>
      )}
    </div>
  );
}
