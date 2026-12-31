export type HelpTopic = 'boletos' | 'pagos' | 'premio' | 'cuenta';

/** Temas de la página de ayuda, en el orden en que alguien los necesita */
export const HELP_TOPICS: ReadonlyArray<{ id: HelpTopic; title: string }> = [
  { id: 'boletos', title: 'Boletos y planes' },
  { id: 'pagos', title: 'Pagos' },
  { id: 'premio', title: 'Sorteo y premio' },
  { id: 'cuenta', title: 'Tu cuenta' },
];

export type FaqItem = {
  question: string;
  answer: string;
  topic: HelpTopic;
  /** Otras palabras con que la gente busca lo mismo */
  keywords?: string;
  /** Dónde se resuelve la duda */
  link?: { href: string; label: string };
};

/**
 * Preguntas frecuentes. Cada respuesta describe lo que la plataforma hace realmente;
 * si cambia un proceso, actualiza también este texto.
 */
export const FAQS: readonly FaqItem[] = [
  {
    question: '¿Cómo participo en un sorteo?',
    topic: 'boletos',
    keywords: 'comprar jugar entrar',
    link: { href: '/sorteos', label: 'Ver sorteos abiertos' },
    answer:
      'Crea tu cuenta gratis, elige un sorteo abierto y la cantidad de boletos. Paga por transferencia o código QR con los datos que te mostramos, sube la foto del comprobante y nuestro equipo lo verifica. Cuando se aprueba, tus boletos aparecen en "Mis boletos" con su número único.',
  },
  {
    question: '¿Cuánto tarda la verificación de mi pago?',
    topic: 'pagos',
    keywords: 'demora aprobar aprobación comprobante transferencia depósito',
    answer:
      'Una persona del equipo revisa cada comprobante manualmente. Te avisamos en la app y por correo cuando el pago se aprueba o si encontramos un problema, con el motivo. Si lo enviaste antes del cierre, lo revisamos aunque la venta ya haya terminado.',
  },
  {
    question: '¿Cómo se elige al ganador?',
    topic: 'premio',
    keywords: 'trampa confiar verificar transparencia',
    link: { href: '/resultados', label: 'Ver resultados' },
    answer:
      'Al cerrar el sorteo publicamos la huella (SHA-256) de una semilla secreta y la huella de la lista de boletos. Al sortear, revelamos la semilla y el ganador se calcula con un algoritmo publicado. En la página de resultados puedes repetir el cálculo en tu navegador y comprobar que ni la semilla ni los boletos cambiaron después de publicarse.',
  },
  {
    question: '¿Qué pasa si gano?',
    topic: 'premio',
    keywords: 'gané ganar reclamar cobrar retirar entrega',
    answer:
      'Recibes un aviso en tu cuenta y por correo. Acepta el premio desde tu inicio antes de la fecha indicada; después te contactamos para coordinar la entrega. Si no respondes a tiempo, el premio pasa a un suplente que sale del mismo cálculo del sorteo. En la página pública de resultados solo mostramos tu nombre abreviado (por ejemplo, "Juan P.") y tu número de boleto.',
  },
  {
    question: '¿Qué significa el porcentaje de la meta?',
    topic: 'premio',
    keywords: 'postergar cancelado cancelar barra',
    link: { href: '/bases', label: 'Leer las bases' },
    answer:
      'Algunos sorteos necesitan una venta mínima para realizarse, y la barra muestra cuánto falta. Si no se alcanza, el sorteo se posterga una sola vez y tus boletos siguen siendo válidos. Si tampoco se alcanza en la nueva fecha, se cancela y te devolvemos el dinero.',
  },
  {
    question: '¿Cómo recibo una devolución?',
    topic: 'pagos',
    keywords: 'reembolso devolver dinero plata',
    link: { href: '/reembolsos', label: 'Política de reembolsos' },
    answer:
      'Te avisamos cuando tengas una. Entra al detalle del pago en "Mis boletos" e indica una cuenta bancaria a tu nombre. Al hacer la transferencia verás ahí mismo la referencia y el comprobante.',
  },
  {
    question: '¿Para qué sirven los planes?',
    topic: 'boletos',
    keywords: 'suscripción mensualidad renovar',
    link: { href: '/#planes', label: 'Ver los planes' },
    answer:
      'Con un plan activo participas automáticamente en los sorteos para suscriptores, sin comprar boletos. Los planes se pagan por período (mes o año) de forma manual: no hay cobros automáticos y no necesitas cancelar nada para dejar de pagar.',
  },
  {
    question: '¿Puedo comprar varios boletos?',
    topic: 'boletos',
    keywords: 'límite cantidad máximo',
    answer:
      'Sí, salvo que el sorteo tenga un máximo por persona; ese límite aparece en la página del sorteo y cuenta también los pagos que están en revisión.',
  },
  {
    question: 'Olvidé mi contraseña, ¿qué hago?',
    topic: 'cuenta',
    keywords: 'clave recuperar cambiar entrar acceso',
    link: { href: '/recuperar', label: 'Recuperar contraseña' },
    answer:
      'En "Iniciar sesión" elige "¿Olvidaste tu contraseña?" y escribe tu correo. Te enviaremos un enlace que vence en 1 hora y solo funciona una vez.',
  },
  {
    question: '¿Quién puede participar?',
    topic: 'cuenta',
    keywords: 'edad menor extranjero requisitos',
    answer:
      'Personas mayores de 18 años con cédula ecuatoriana válida. Cada cédula puede tener una sola cuenta.',
  },
];
