import 'server-only';

import { getMailSettings } from './settings';

type Mail = { to: string; subject: string; text: string; html?: string };

/** Un servidor de correo que no responde no debe retener al proceso */
const SMTP_TIMEOUT_MS = 10_000;

export function mailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST);
}

/**
 * Envía un correo por SMTP si está configurado (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM).
 * Sin configuración, el contenido se imprime en la consola del servidor (modo desarrollo).
 */
export async function sendMail(mail: Mail): Promise<{ delivered: boolean }> {
  if (!mailConfigured()) {
    console.info(`\n[CORREO NO ENVIADO: falta SMTP_HOST] Para: ${mail.to}\nAsunto: ${mail.subject}\n${mail.text}\n`);
    return { delivered: false };
  }

  const nodemailer = await import('nodemailer');
  const { senderName } = await getMailSettings();
  const port = Number(process.env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    connectionTimeout: SMTP_TIMEOUT_MS,
    greetingTimeout: SMTP_TIMEOUT_MS,
    socketTimeout: SMTP_TIMEOUT_MS,
  });

  // MAIL_FROM puede venir como "Nombre <correo>": el nombre se edita desde el panel
  const from = process.env.MAIL_FROM || process.env.SMTP_USER || '';
  await transporter.sendMail({
    from: { name: senderName, address: from.match(/<([^>]+)>/)?.[1] ?? from },
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  });
  return { delivered: true };
}
