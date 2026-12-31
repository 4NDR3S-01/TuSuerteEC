import 'server-only';

import { Prisma } from '@prisma/client';
import { prisma } from '../db';

/** «Invita y gana» (editable desde Promoción). Lo ya entregado conserva sus condiciones. */
export type ReferralSettings = {
  enabled: boolean;
  /** Descuento de quien invita */
  percent: number;
  /** Descuento de la persona invitada en su primera compra; 0 = ninguno */
  friendPercent: number;
  /** Lo mínimo que debe pagar la persona invitada para que haya premio */
  minPaymentCents: number;
  /** Premios por persona al mes */
  monthlyLimit: number;
  /** Días de vigencia de cada descuento */
  validityDays: number;
  /** Tope por compra de los descuentos ganados: porcentaje y monto, el que sea menor */
  capPercent: number;
  capCents: number;
};

export const DEFAULT_REFERRAL_SETTINGS: ReferralSettings = {
  enabled: true, percent: 10, friendPercent: 10, minPaymentCents: 500, monthlyLimit: 10, validityDays: 90, capPercent: 30, capCents: 1000,
};

export async function getReferralSettings(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<ReferralSettings> {
  const row = await db.app_settings.findUnique({ where: { key: 'referral_program' } });
  const value = (row?.value ?? {}) as Record<string, unknown>;
  // Lo guardado antes de una opción nueva toma el valor por defecto
  return Object.fromEntries(
    Object.entries(DEFAULT_REFERRAL_SETTINGS).map(([key, fallback]) => [key, typeof value[key] === typeof fallback ? value[key] : fallback]),
  ) as ReferralSettings;
}

/** Valida lo que escribió el administrador */
export function parseReferralSettings(input: unknown): ReferralSettings {
  const value = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    enabled: Boolean(value.enabled),
    percent: wholeNumber(value.percent, 1, 50, 'El descuento de quien invita'),
    friendPercent: wholeNumber(value.friendPercent, 0, 50, 'El descuento de la persona invitada'),
    minPaymentCents: wholeNumber(value.minPaymentCents, 0, 100_000, 'El pago mínimo (en centavos)'),
    monthlyLimit: wholeNumber(value.monthlyLimit, 1, 100, 'El máximo de premios al mes'),
    validityDays: wholeNumber(value.validityDays, 1, 730, 'La vigencia'),
    capPercent: wholeNumber(value.capPercent, 1, 90, 'El tope en porcentaje'),
    capCents: wholeNumber(value.capCents, 1, 100_000, 'El tope en dinero (en centavos)'),
  };
}

export async function saveReferralSettings(settings: ReferralSettings, updatedBy: string) {
  await prisma.app_settings.upsert({
    where: { key: 'referral_program' },
    update: { value: settings as unknown as Prisma.InputJsonValue, updated_by: updatedBy },
    create: { key: 'referral_program', value: settings as unknown as Prisma.InputJsonValue, updated_by: updatedBy },
  });
}

// ---------------------------------------------------------------------------
// Saldo prepagado
// ---------------------------------------------------------------------------

export type BalanceSettings = {
  /** Apagado hasta tener la consulta legal. Lo que ya haya se puede retirar siempre. */
  enabled: boolean;
  /** Máximo por persona */
  maxCents: number;
  minTopupCents: number;
};
export const DEFAULT_BALANCE_SETTINGS: BalanceSettings = { enabled: false, maxCents: 10_000, minTopupCents: 500 };

export async function getBalanceSettings(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<BalanceSettings> {
  const row = await db.app_settings.findUnique({ where: { key: 'balance' } });
  return { ...DEFAULT_BALANCE_SETTINGS, ...((row?.value ?? {}) as Partial<BalanceSettings>) };
}

export function parseBalanceSettings(input: unknown): BalanceSettings {
  const value = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const maxCents = wholeNumber(value.maxCents, 100, 1_000_000, 'El saldo máximo (en centavos)');
  return { enabled: value.enabled === true, maxCents, minTopupCents: wholeNumber(value.minTopupCents, 100, maxCents, 'La recarga mínima (en centavos)') };
}

export async function saveBalanceSettings(settings: BalanceSettings, updatedBy: string) {
  const value = settings as unknown as Prisma.InputJsonValue;
  await prisma.app_settings.upsert({ where: { key: 'balance' }, update: { value, updated_by: updatedBy }, create: { key: 'balance', value, updated_by: updatedBy } });
}

// ---------------------------------------------------------------------------
// Datos del negocio y plazos (página Configuración)
// ---------------------------------------------------------------------------

export type RaffleSettings = {
  /** Horas para revisar los pagos enviados antes del cierre */
  reviewHours: number;
  /** Días que se posterga un sorteo que no alcanza su meta */
  postponeDays: number;
  /** Días que tiene el ganador para aceptar el premio */
  claimDays: number;
};
export type OrganizerSettings = { legalName: string | null; taxId: string | null; address: string | null };
export type ContactSettings = {
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  facebook: string | null;
  hours: string | null;
};
export type MailSettings = { senderName: string };

export type SettingsGroup = 'raffles' | 'organizer' | 'contact' | 'mail';

export const DEFAULT_RAFFLE_SETTINGS: RaffleSettings = { reviewHours: 24, postponeDays: 7, claimDays: 7 };

/** Error con mensaje apto para mostrar al administrador */
export class SettingsError extends Error {}

function text(value: unknown, max: number, label: string): string | null {
  const clean = String(value ?? '').trim();
  if (clean.length > max) throw new SettingsError(`${label} supera los ${max} caracteres.`);
  return clean || null;
}

function wholeNumber(value: unknown, min: number, max: number, label: string): number {
  const number = value === '' || value === null ? NaN : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new SettingsError(`${label} debe ser un número entero entre ${min} y ${max}.`);
  }
  return number;
}

/** Valida los datos de un grupo y devuelve solo los campos conocidos */
export function parseSettings(group: SettingsGroup, input: unknown): RaffleSettings | OrganizerSettings | ContactSettings | MailSettings {
  const value = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  switch (group) {
    case 'raffles':
      return {
        reviewHours: wholeNumber(value.reviewHours, 1, 168, 'El plazo de revisión'),
        postponeDays: wholeNumber(value.postponeDays, 1, 60, 'Los días de postergación'),
        claimDays: wholeNumber(value.claimDays, 1, 60, 'El plazo del ganador'),
      };
    case 'organizer': {
      const taxId = text(value.taxId, 13, 'El RUC');
      if (taxId && !/^\d{10}(?!000)\d{3}$/.test(taxId)) throw new SettingsError('El RUC debe tener 13 dígitos y terminar en el número de establecimiento, como 001.');
      return { legalName: text(value.legalName, 160, 'La razón social'), taxId, address: text(value.address, 200, 'La dirección') };
    }
    case 'contact': {
      const email = text(value.email, 160, 'El correo');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new SettingsError('El correo de contacto no es válido.');
      const facebook = text(value.facebook, 200, 'Facebook');
      if (facebook && !/^https:\/\/\S+$/.test(facebook)) throw new SettingsError('El enlace de Facebook debe empezar con https://');
      const instagram = text(value.instagram, 200, 'Instagram');
      if (instagram && !/^(https:\/\/\S+|@?[\w.]+)$/.test(instagram)) throw new SettingsError('Escribe tu usuario de Instagram o el enlace completo.');
      const phone = text(value.phone, 30, 'El teléfono');
      const whatsapp = text(value.whatsapp, 30, 'El WhatsApp');
      for (const number of [phone, whatsapp]) {
        if (number && !/^\+?[\d\s()-]{7,}$/.test(number)) throw new SettingsError('El teléfono y el WhatsApp solo pueden llevar números, espacios y +.');
      }
      return { email, phone, whatsapp, instagram, facebook, hours: text(value.hours, 120, 'El horario') };
    }
    case 'mail':
      return { senderName: text(value.senderName, 60, 'El remitente') ?? 'TuSuerte' };
    default:
      throw new SettingsError('Grupo de configuración no válido.');
  }
}

async function readGroup(group: SettingsGroup): Promise<Record<string, unknown>> {
  const row = await prisma.app_settings.findUnique({ where: { key: group } });
  return (row?.value ?? {}) as Record<string, unknown>;
}

/** Valor del panel o, si está vacío, el de la variable de entorno */
function withFallback(value: unknown, variable: string): string | null {
  return String(value ?? '').trim() || process.env[variable]?.trim() || null;
}

export async function getRaffleSettings(): Promise<RaffleSettings> {
  return { ...DEFAULT_RAFFLE_SETTINGS, ...(await readGroup('raffles')) };
}

export async function getOrganizerSettings(): Promise<OrganizerSettings> {
  const value = await readGroup('organizer');
  return {
    legalName: withFallback(value.legalName, 'NEXT_PUBLIC_LEGAL_NAME'),
    taxId: withFallback(value.taxId, 'NEXT_PUBLIC_LEGAL_TAX_ID'),
    address: withFallback(value.address, 'NEXT_PUBLIC_LEGAL_ADDRESS'),
  };
}

export async function getContactSettings(): Promise<ContactSettings> {
  const value = await readGroup('contact');
  return {
    email: withFallback(value.email, 'NEXT_PUBLIC_CONTACT_EMAIL'),
    phone: withFallback(value.phone, 'NEXT_PUBLIC_CONTACT_PHONE'),
    whatsapp: withFallback(value.whatsapp, 'NEXT_PUBLIC_CONTACT_WHATSAPP'),
    instagram: withFallback(value.instagram, 'NEXT_PUBLIC_CONTACT_INSTAGRAM'),
    facebook: withFallback(value.facebook, 'NEXT_PUBLIC_CONTACT_FACEBOOK'),
    hours: withFallback(value.hours, 'NEXT_PUBLIC_CONTACT_HOURS'),
  };
}

export async function getMailSettings(): Promise<MailSettings> {
  const value = await readGroup('mail');
  return { senderName: String(value.senderName ?? '').trim() || 'TuSuerte' };
}

/** Guarda un grupo ya validado y devuelve lo que había antes (para la auditoría) */
export async function saveSettings(group: SettingsGroup, value: ReturnType<typeof parseSettings>, updatedBy: string) {
  const before = await prisma.app_settings.findUnique({ where: { key: group } });
  const json = value as unknown as Prisma.InputJsonValue;
  await prisma.app_settings.upsert({
    where: { key: group },
    update: { value: json, updated_by: updatedBy },
    create: { key: group, value: json, updated_by: updatedBy },
  });
  return before?.value ?? null;
}
