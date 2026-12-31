/** Convierte los registros de auditoría en frases que cualquiera entiende */

type Data = Record<string, unknown>;
type Phrase = string | ((data: Data) => string);

const FIELD_LABELS: Record<string, string> = {
  title: 'título', description: 'descripción', prize_description: 'premio', prize_category: 'categoría', image_url: 'imagen', photos: 'fotos', cash_amount: 'monto del premio', start_date: 'fecha de apertura', end_date: 'fecha de cierre',
  draw_date: 'fecha del sorteo', entry_mode: 'modalidad', total_winners: 'cantidad de ganadores', max_entries_per_user: 'máximo por persona', is_trending: 'destacado', ticket_price: 'precio del boleto',
  min_tickets: 'meta de boletos', min_amount_cents: 'meta de dinero', prize_cost: 'costo del premio', extra_costs: 'otros gastos', terms: 'condiciones',
};

const because = (phrase: string, key = 'reason'): Phrase => (data) => (typeof data[key] === 'string' && data[key] ? `${phrase}: ${data[key]}` : phrase);

/** Cada frase continúa a quien lo hizo: «Ana Vera» + «aprobó un pago» */
export const AUDIT_ACTIONS: Record<string, Phrase> = {
  'auth.login': 'inició sesión',
  'auth.register': 'creó su cuenta',
  'auth.password_reset': 'restableció su contraseña',
  'auth.password_change': 'cambió su contraseña',
  'user.role_change': 'cambió el rol de una cuenta',
  'user.create_team_member': 'creó una cuenta del equipo',
  'user.suspend': 'suspendió una cuenta',
  'user.reactivate': 'reactivó una cuenta',
  'user.delete': 'eliminó una cuenta',
  'user.email_change': 'cambió el correo de una cuenta',
  'payment.request': 'envió un pago para revisión',
  'payment.approve': 'aprobó un pago',
  'payment.reject': (data) => `${(because('rechazó un pago') as (value: Data) => string)(data)}${data.money_received === true ? ' (el dinero sí llegó)' : ''}`,
  'payment_method.create': 'creó un método de cobro',
  'payment_method.update': 'editó un método de cobro',
  'payment_method.activate': 'activó un método de cobro',
  'payment_method.deactivate': 'desactivó un método de cobro',
  'payment_method.delete': 'eliminó un método de cobro',
  'plan.create': 'creó un plan',
  'plan.update': 'editó un plan',
  'plan.duplicate': 'duplicó un plan',
  'plan.activate': 'activó un plan',
  'plan.featured': 'cambió el plan destacado',
  'plan.deactivate': 'desactivó un plan',
  'plan.delete': 'eliminó un plan',
  'discount.create': 'creó un código de descuento',
  'discount.activate': 'activó un código de descuento',
  'discount.deactivate': 'desactivó un código de descuento',
  'discount.delete': 'eliminó un código de descuento',
  'raffle.create': 'creó el sorteo',
  'raffle.update': (data) => {
    const changes = data.changes && typeof data.changes === 'object' ? Object.keys(data.changes) : [];
    return changes.length > 0 ? `editó el sorteo: ${changes.map((key) => FIELD_LABELS[key] ?? key).join(', ')}` : 'editó el sorteo';
  },
  'raffle.delete': 'eliminó un sorteo',
  'raffle.status_change': (data) => (data.to === 'active' ? 'publicó el sorteo' : data.to === 'draft' ? 'devolvió el sorteo a borrador' : 'cambió el estado del sorteo'),
  'raffle.sale_end': 'cerró la venta de boletos',
  'raffle.close': 'cerró la lista de boletos',
  'raffle.draw': 'realizó el sorteo',
  'raffle.draw_integrity_failed': 'detectó que la lista de boletos cambió después del cierre',
  'raffle.postpone': 'postergó el sorteo',
  'raffle.cancel': because('canceló el sorteo'),
  'raffle.pause': because('pausó el sorteo'),
  'raffle.resume': 'reanudó el sorteo',
  'raffle.exclude': because('excluyó a una persona del sorteo'),
  'raffle.complete': 'finalizó el sorteo',
  'winner.contact': 'registró un intento de contacto con un ganador',
  'winner.contacted': 'registró un contacto con el ganador',
  'winner.accept': 'registró que el premio fue aceptado',
  'winner.forfeit': 'pasó el premio a un suplente o dejó el puesto vacío',
  'winner.delivered': 'registró la entrega del premio',
  'winner.testimonial': 'actualizó el testimonio del ganador',
  'payment.correct': (data) => `${data.kind === 'void' ? 'anuló la aprobación de un pago' : data.kind === 'reopen' ? 'devolvió un pago rechazado a revisión' : 'corrigió el monto recibido de un pago'}${typeof data.reason === 'string' ? `: ${data.reason}` : ''}`,
  'payment.balance': 'compró con su saldo',
  'refund.create': 'creó una devolución',
  'refund.to_balance': 'pasó una devolución a su saldo',
  'balance.withdraw': 'pidió retirar saldo',
  'balance.adjust_request': because('pidió un ajuste de saldo'),
  'balance.adjust_approve': 'aprobó un ajuste de saldo',
  'balance.adjust_reject': 'rechazó un ajuste de saldo',
  'settings.balance_update': 'cambió los ajustes del saldo',
  'refund.account': 'registró la cuenta para una devolución',
  'refund.reveal_account': 'consultó el número de cuenta de una devolución',
  'refund.pay': 'pagó una devolución',
  'refund.dismiss': because('descartó una devolución'),
  'live_event.create': 'creó una transmisión',
  'live_event.update': 'editó una transmisión',
  'live_event.delete': 'eliminó una transmisión',
  'live_event.status_change': 'cambió el estado de una transmisión',
  'live_event.visibility': 'cambió la visibilidad de una transmisión',
  'live_event.alert': 'cambió la barra de aviso',
  'site.publish': (data) => `publicó cambios en el sitio${typeof data.number === 'number' ? ` (versión ${data.number})` : ''}`,
  'settings.update': 'cambió los ajustes',
  'settings.referral_update': 'cambió el programa de referidos',
  'mail.retry': 'reintentó correos fallidos',
  'mail.dismiss': 'descartó un correo fallido',
  'referral.reward': 'entregó una recompensa por referido',
  'referral.void': 'anuló una recompensa por referido',
  'referral.blocked': 'no premió una invitación entre cuentas de la misma persona',
};

export function describeAudit(log: { action: string; data: unknown; actor_role: string | null }, actorName: string | null): string {
  const who = actorName ?? (!log.actor_role || log.actor_role === 'system' ? 'El sistema' : 'Una cuenta eliminada');
  const phrase = AUDIT_ACTIONS[log.action];
  if (!phrase) return `${who}: ${log.action}`;
  const data = log.data && typeof log.data === 'object' && !Array.isArray(log.data) ? (log.data as Data) : {};
  return `${who} ${typeof phrase === 'string' ? phrase : phrase(data)}`;
}
