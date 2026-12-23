'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { sendTestMail, updateSettings } from '../../lib/actions/settings';
import type { ContactSettings, MailSettings, OrganizerSettings, RaffleSettings, SettingsGroup } from '../../lib/settings';
import { useToast } from '../../hooks/use-toast';
import { orOffline } from '../../lib/offline';
import { Button, Card, Field, Input } from '../ui/kit';

type FieldDef = { name: string; label: string; hint?: string; type?: string; min?: number; max?: number; placeholder?: string };

/** Un grupo de datos con su propio botón: guardar uno no toca los demás */
function SettingsCard({ group, title, description, fields, initial, children }: {
  group: SettingsGroup;
  title: string;
  description: string;
  fields: FieldDef[];
  initial: Record<string, string | number | null>;
  children?: ReactNode;
}) {
  const router = useRouter();
  const { showToast } = useToast();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(({ name }) => [name, String(initial[name] ?? '')])));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await orOffline(updateSettings(group, values));
    setSaving(false);
    if (!result.success) return setError(result.error ?? 'No se pudo guardar.');
    showToast({ type: 'success', description: 'Configuración guardada.' });
    router.refresh();
  };

  return (
    <Card className="p-5 sm:p-6">
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div>
          <h2 className="text-lg font-bold">{title}</h2>
          <p className="mt-1 text-sm text-[color:var(--muted-foreground)]">{description}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((field) => (
            <Field key={field.name} label={field.label} htmlFor={`st-${group}-${field.name}`} hint={field.hint}>
              <Input
                id={`st-${group}-${field.name}`}
                type={field.type ?? 'text'}
                min={field.min}
                max={field.max}
                placeholder={field.placeholder}
                value={values[field.name]}
                onChange={(event) => setValues((prev) => ({ ...prev, [field.name]: event.target.value }))}
              />
            </Field>
          ))}
        </div>
        {error && <p role="alert" className="text-sm font-medium text-[color:var(--danger)]">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {children}
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 className="animate-spin" aria-hidden />} Guardar
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function RaffleTermsForm({ raffles }: { raffles: RaffleSettings }) {
  return (
    <SettingsCard
      group="raffles"
      title="Plazos de los sorteos"
      description="Se aplican a los sorteos que publiques desde ahora. Los ya publicados conservan los suyos."
      initial={raffles}
      fields={[
        { name: 'reviewHours', label: 'Revisión de pagos (horas)', type: 'number', min: 1, max: 168, hint: 'Tiempo para revisar los pagos enviados antes del cierre.' },
        { name: 'postponeDays', label: 'Postergación (días)', type: 'number', min: 1, max: 60, hint: 'Se aplica una sola vez si no se alcanza la meta.' },
        { name: 'claimDays', label: 'Plazo del ganador (días)', type: 'number', min: 1, max: 60, hint: 'Si no acepta el premio, pasa al suplente.' },
      ]}
    />
  );
}

export function BusinessForm({ organizer, contact }: { organizer: OrganizerSettings; contact: ContactSettings }) {
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <SettingsCard
        group="organizer"
        title="Organizador"
        description="Aparece en las bases, la política de privacidad y el pie de página."
        initial={organizer}
        fields={[
          { name: 'legalName', label: 'Razón social' },
          { name: 'taxId', label: 'RUC', hint: '13 dígitos' },
          { name: 'address', label: 'Dirección' },
        ]}
      />
      <SettingsCard
        group="contact"
        title="Contacto"
        description="Lo que dejes vacío no se muestra en el sitio."
        initial={contact}
        fields={[
          { name: 'email', label: 'Correo', type: 'email' },
          { name: 'whatsapp', label: 'WhatsApp', placeholder: '+593 99 123 4567' },
          { name: 'phone', label: 'Teléfono' },
          { name: 'instagram', label: 'Instagram', placeholder: '@tusuerte' },
          { name: 'facebook', label: 'Facebook', placeholder: 'https://facebook.com/…' },
          { name: 'hours', label: 'Horario de atención' },
        ]}
      />
    </div>
  );
}

function TestMailButton() {
  const { showToast } = useToast();
  const [sending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    const result = await orOffline(sendTestMail());
    setSending(false);
    showToast(result.success ? { type: 'success', description: 'Correo enviado. Revisa tu bandeja.' } : { type: 'error', description: result.error ?? 'No se pudo enviar.' });
  };
  return (
    <Button variant="secondary" disabled={sending} onClick={() => void send()}>
      {sending && <Loader2 className="animate-spin" aria-hidden />} Enviarme una prueba
    </Button>
  );
}

export function MailForm({ mail, outbox }: { mail: MailSettings; outbox: { configured: boolean; pending: number; failed: number } }) {
  return (
    <SettingsCard
      group="mail"
      title="Correo"
      description="Nombre que verán los participantes al recibir un aviso."
      initial={mail}
      fields={[{ name: 'senderName', label: 'Remitente' }]}
    >
      <p className="mr-auto text-sm text-[color:var(--muted-foreground)]">
        {outbox.configured ? 'Servidor de correo configurado' : 'Servidor de correo sin configurar'} · {outbox.pending} en espera · {outbox.failed} fallidos
      </p>
      <TestMailButton />
    </SettingsCard>
  );
}
