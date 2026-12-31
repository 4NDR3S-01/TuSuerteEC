import { FAQS, HELP_TOPICS, type FaqItem, type HelpTopic } from '../../config/help';
import { LEGAL_TEXTS } from '../../config/legal';

/**
 * Lo que se puede editar del sitio público: textos, preguntas, secciones de la portada y documentos legales.
 * La estructura de cada página es fija; aquí están los campos, sus límites y su texto de fábrica.
 */
export const SITE_DOCUMENTS = {
  inicio: { label: 'Página de inicio', path: '/', kind: 'fields' },
  ayuda: { label: 'Preguntas de ayuda', path: '/ayuda', kind: 'questions' },
  nosotros: { label: 'Sobre nosotros', path: '/sobre-nosotros', kind: 'fields' },
  terminos: { label: 'Términos y condiciones', path: '/terminos', kind: 'legal' },
  bases: { label: 'Bases de los sorteos', path: '/bases', kind: 'legal' },
  privacidad: { label: 'Política de privacidad', path: '/privacidad', kind: 'legal' },
  reembolsos: { label: 'Política de reembolsos', path: '/reembolsos', kind: 'legal' },
} as const;
export type SiteDocumentId = keyof typeof SITE_DOCUMENTS;
export type LegalDocumentId = keyof typeof LEGAL_TEXTS;
export const isSiteDocument = (value: unknown): value is SiteDocumentId => typeof value === 'string' && Object.hasOwn(SITE_DOCUMENTS, value);

export const HOME_SECTIONS = { more: 'Más sorteos', proof: 'Compruébalo', plans: 'Planes', faq: 'Preguntas' } as const;
export type HomeSection = keyof typeof HOME_SECTIONS;
export type SectionState = { id: HomeSection; hidden: boolean };
export type SiteQuestion = { id: string; question: string; answer: string; topic: HelpTopic; keywords: string; linkHref: string; linkLabel: string };

export type FieldsContent = { fields: Record<string, string>; sections: SectionState[] };
export type QuestionsContent = { questions: SiteQuestion[] };
export type LegalContent = { intro: string; body: string };
export type SiteContent = FieldsContent | QuestionsContent | LegalContent;
export type ContentOf<Id extends SiteDocumentId> = Id extends LegalDocumentId ? LegalContent : Id extends 'ayuda' ? QuestionsContent : FieldsContent;

export type FieldDef = { key: string; label: string; max: number; text: string; long?: boolean; hint?: string; tokens?: string[] };
export type FieldGroup = { title: string; hint?: string; fields: FieldDef[] };

const title = (key: string, text: string, label = 'Título', extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, max: 70, text, ...extra });
const long = (key: string, text: string, label = 'Texto', extra: Partial<FieldDef> = {}): FieldDef => ({ key, label, max: 320, text, long: true, ...extra });

export const HOME_GROUPS: FieldGroup[] = [
  { title: 'Portada sin sorteos abiertos', hint: 'Con un sorteo abierto, la portada es su premio.', fields: [
    title('opening_title', 'El próximo sorteo está por salir'),
    long('opening_text', 'Compras tu boleto, una persona verifica tu pago y el ganador sale de un cálculo que puedes comprobar desde tu celular.'),
  ] },
  { title: 'Cómo funciona', hint: 'Acompaña a la película del boleto: son siempre cuatro pasos.', fields: [
    title('how_title', 'Cómo funciona'),
    title('step1_title', 'Pagas por transferencia o QR', 'Paso 1'),
    long('step1_text', 'Ves el total exacto antes de pagar. Después subes la foto del comprobante desde tu celular.', 'Texto del paso 1', { max: 200 }),
    title('step2_title', 'Una persona revisa tu pago', 'Paso 2'),
    long('step2_text', 'Si todo está bien, tu boleto recibe su número único. Si algo no cuadra, te decimos el motivo para que lo corrijas.', 'Texto del paso 2', { max: 200 }),
    title('step3_title', 'El sistema sortea a la hora fijada', 'Paso 3'),
    long('step3_text', 'Nadie elige al ganador a mano. Al cerrar la venta publicamos la lista de boletos y su huella digital; el resultado sale de un cálculo que puedes repetir tú.', 'Texto del paso 3', { max: 200 }),
    title('step4_title', 'Aceptas el premio y te lo entregamos', 'Paso 4'),
    long('step4_text', 'Te avisamos en tu cuenta y por correo. Cuando aceptas, te contactamos para coordinar la entrega.', 'Texto del paso 4', { max: 200 }),
  ] },
  { title: 'Más sorteos', fields: [title('more_title', 'Más sorteos')] },
  { title: 'Compruébalo', fields: [
    title('proof_title', 'No nos creas: haz la cuenta'),
    long('proof_empty', 'Cuando se realice el primer sorteo, aquí estará el boleto ganador con los datos para repetir el cálculo en tu navegador.', 'Texto antes del primer sorteo'),
    title('doubt1_title', '¿Y si no se venden suficientes boletos?', 'Duda 1'),
    long('doubt1_text', 'El sorteo se posterga una sola vez y tus boletos siguen valiendo. Si tampoco llega a la meta, se cancela y te devolvemos tu dinero.', 'Respuesta 1'),
    title('doubt2_title', '¿Y si el ganador no responde?', 'Duda 2'),
    long('doubt2_text', 'Tiene un plazo para aceptar. Si se vence, el premio pasa a un suplente que salió en el mismo sorteo.', 'Respuesta 2'),
    title('doubt3_title', '¿Quién ve mis datos?', 'Duda 3'),
    long('doubt3_text', 'Tu comprobante solo lo ve el equipo que revisa pagos. En los resultados aparece tu nombre abreviado y tu número de boleto.', 'Respuesta 3'),
  ] },
  { title: 'Planes', hint: 'Los planes y sus precios se editan en Promoción. Sin planes activos, la sección no sale.', fields: [
    title('plans_title', 'Participa sin comprar cada boleto'),
    long('plans_text', 'Con un plan entras solo a los sorteos para suscriptores. Lo pagas por período y no hay cobros automáticos: si no renuevas, simplemente termina.'),
  ] },
  { title: 'Preguntas', hint: 'Muestra las seis primeras de «Preguntas de ayuda».', fields: [title('faq_title', 'Antes de participar')] },
  { title: 'Cierre', fields: [
    title('closing_dated', 'Tu número puede estar en el sorteo del {fecha}', 'Título con un sorteo abierto', { tokens: ['fecha'] }),
    title('closing_title', 'Entérate primero del próximo sorteo', 'Título sin sorteos abiertos'),
    title('closing_cta', 'Crear cuenta gratis', 'Botón', { max: 30 }),
  ] },
];

const FACTUAL = 'Cuenta solo lo que el sistema hace de verdad en cada sorteo.';
export const ABOUT_GROUPS: FieldGroup[] = [
  { title: 'Portada', fields: [
    title('opening_title', 'Sorteos en línea que puedes comprobar'),
    long('opening_text', '{organizador} opera una plataforma de sorteos en Ecuador. Las reglas se publican antes y el resultado se puede verificar después, para que no dependas de la confianza ciega.'),
  ] },
  { title: 'Antes', hint: FACTUAL, fields: [
    title('before1_title', 'Las condiciones no empeoran', 'Punto 1'),
    long('before1_text', 'Cuando un sorteo ya tiene participantes, el sistema impide cambiar el premio, el precio o adelantar las fechas.', 'Texto del punto 1'),
    title('before2_title', 'Los pagos se revisan uno a uno', 'Punto 2'),
    long('before2_text', 'Cada comprobante lo revisa una persona del equipo, que nunca puede aprobar sus propios pagos.', 'Texto del punto 2'),
  ] },
  { title: 'Durante', hint: FACTUAL, fields: [
    title('during1_title', 'La lista de boletos queda fija', 'Punto 1'),
    long('during1_text', 'Al cerrar publicamos su huella y la de una semilla secreta. Si después cambiara un solo boleto, la huella sería otra.', 'Texto del punto 1'),
    title('during2_title', 'El ganador sale de un cálculo', 'Punto 2'),
    long('during2_text', 'En la fecha del sorteo se revela la semilla y un algoritmo publicado calcula los boletos ganadores.', 'Texto del punto 2'),
  ] },
  { title: 'Después', hint: FACTUAL, fields: [
    title('after1_title', 'Cualquiera puede repetirlo', 'Punto 1'),
    long('after1_text', 'La semilla y la lista de boletos quedan publicadas. Puedes hacer el mismo cálculo en tu navegador.', 'Texto del punto 1'),
    title('after2_title', 'Tu nombre sale abreviado', 'Punto 2'),
    long('after2_text', 'En los resultados solo aparecen el nombre abreviado del ganador y su número de boleto.', 'Texto del punto 2'),
  ] },
  { title: 'Una persona, una cuenta', fields: [
    title('person_title', 'Una persona, una cuenta'),
    long('person_text', 'El registro con cédula evita cuentas duplicadas y permite confirmar la identidad del ganador antes de entregar el premio.'),
    title('person1_title', 'Comprobantes privados', 'Punto 1'),
    long('person1_text', 'Solo los ven su dueño y quien revisa los pagos.', 'Texto del punto 1'),
    title('person2_title', 'Todo queda registrado', 'Punto 2'),
    long('person2_text', 'Aprobaciones, cambios de sorteos y ejecuciones se guardan con quién los hizo y cuándo.', 'Texto del punto 2'),
  ] },
  { title: 'Cierre', fields: [
    title('check_title', 'Comprueba un sorteo ya realizado'),
    long('check_text', 'Entra a cualquier resultado y presiona «Verificar en mi navegador».'),
  ] },
];

/** Datos que se escriben entre llaves y salen de Ajustes: así el texto no queda viejo al cambiar un plazo */
export const TOKENS: Record<string, string> = {
  organizador: 'Nombre del organizador',
  contacto: 'Correo o teléfono de contacto',
  horas_de_revision: 'Plazo para revisar pagos',
  dias_de_postergacion: 'Días que se posterga un sorteo',
  dias_para_aceptar: 'Plazo para aceptar el premio',
  fecha: 'Fecha del sorteo',
};
export const TEXT_TOKENS = ['organizador', 'horas_de_revision', 'dias_de_postergacion', 'dias_para_aceptar'];
export const LEGAL_TOKENS = ['organizador', 'contacto', 'horas_de_revision', 'dias_de_postergacion', 'dias_para_aceptar'];

export const QUESTION_LIMITS = { question: 120, answer: 700, keywords: 120, linkHref: 200, linkLabel: 40 } as const;
export const MAX_QUESTIONS = 40;
export const LEGAL_LIMITS = { intro: 300, body: 40_000 } as const;
/** Cuántas preguntas salen también en la portada */
export const HOME_QUESTIONS = 6;

export const groupsOf = (id: SiteDocumentId): FieldGroup[] => (id === 'inicio' ? HOME_GROUPS : id === 'nosotros' ? ABOUT_GROUPS : []);
const fieldsOf = (id: SiteDocumentId) => groupsOf(id).flatMap((group) => group.fields);
const isLegal = (id: SiteDocumentId): id is LegalDocumentId => SITE_DOCUMENTS[id].kind === 'legal';

const toQuestion = (faq: FaqItem, index: number): SiteQuestion => ({ id: `q${index + 1}`, question: faq.question, answer: faq.answer, topic: faq.topic, keywords: faq.keywords ?? '', linkHref: faq.link?.href ?? '', linkLabel: faq.link?.label ?? '' });

/** Fecha del texto de fábrica */
export const defaultDate = (id: SiteDocumentId) => new Date(isLegal(id) ? LEGAL_TEXTS[id].updatedAt : LEGAL_TEXTS.terminos.updatedAt);

export function defaultContent<Id extends SiteDocumentId>(id: Id): ContentOf<Id> {
  const content: SiteContent = isLegal(id) ? { intro: LEGAL_TEXTS[id].intro, body: LEGAL_TEXTS[id].body }
    : id === 'ayuda' ? { questions: FAQS.map(toQuestion) }
      : { fields: Object.fromEntries(fieldsOf(id).map(({ key, text }) => [key, text])), sections: id === 'inicio' ? (Object.keys(HOME_SECTIONS) as HomeSection[]).map((section) => ({ id: section, hidden: false })) : [] };
  return content as ContentOf<Id>;
}

/** Error con mensaje apto para mostrar */
export class SiteContentError extends Error {}

const record = (value: unknown) => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;

/** Los saltos de línea se unifican y los espacios del final no cuentan como un cambio */
function clean(value: unknown, max: number, label: string): string {
  const text = (typeof value === 'string' ? value : '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
  if (text.length > max) throw new SiteContentError(`«${label}» supera los ${max} caracteres.`);
  return text;
}

/**
 * Deja solo lo que la página conoce, siempre en el mismo orden: dos contenidos iguales dan el mismo JSON.
 * Un campo nuevo que todavía no estaba guardado toma su texto de fábrica.
 */
export function parseContent<Id extends SiteDocumentId>(id: Id, input: unknown): ContentOf<Id> {
  const value = record(input);
  let content: SiteContent;
  if (isLegal(id)) {
    content = { intro: clean(value.intro, LEGAL_LIMITS.intro, 'Introducción').replace(/\s*\n\s*/g, ' '), body: clean(value.body, LEGAL_LIMITS.body, 'Texto') };
  } else if (id === 'ayuda') {
    const list = Array.isArray(value.questions) ? value.questions : [];
    if (list.length > MAX_QUESTIONS) throw new SiteContentError(`Puedes tener hasta ${MAX_QUESTIONS} preguntas.`);
    const used = new Set<string>();
    content = {
      questions: list.map((item, index) => {
        const row = record(item);
        const own = typeof row.id === 'string' && /^[\w-]{1,40}$/.test(row.id) && !used.has(row.id) ? row.id : `n${index}-${list.length}`;
        used.add(own);
        const text = (key: keyof typeof QUESTION_LIMITS) => clean(row[key], QUESTION_LIMITS[key], `Pregunta ${index + 1}`);
        return { id: own, question: text('question'), answer: text('answer'), topic: HELP_TOPICS.find((topic) => topic.id === row.topic)?.id ?? HELP_TOPICS[0].id, keywords: text('keywords'), linkHref: text('linkHref'), linkLabel: text('linkLabel') };
      }),
    };
  } else {
    const fields = record(value.fields);
    const known = Object.keys(id === 'inicio' ? HOME_SECTIONS : {}) as HomeSection[];
    const given = (Array.isArray(value.sections) ? value.sections : []).map(record);
    const order = [...new Set([...given.map((row) => row.id as HomeSection).filter((section) => known.includes(section)), ...known])];
    content = {
      fields: Object.fromEntries(fieldsOf(id).map((def) => [def.key, clean(fields[def.key] ?? def.text, def.max, def.label)])),
      sections: order.map((section) => ({ id: section, hidden: given.find((row) => row.id === section)?.hidden === true })),
    };
  }
  return content as ContentOf<Id>;
}

const tokensIn = (text: string) => [...text.matchAll(/\{([^{}\n]*)\}/g)].map((match) => match[1]);
/** Una dirección de este sitio, un sitio seguro o un correo. Nada que ejecute código. */
export const isSafeLink = (href: string) => /^(\/(?![/\\])|#|https:\/\/|mailto:)[^\s\\]*$/.test(href);

function textProblems(text: string, where: string, tokens: readonly string[]): string[] {
  if (!text) return [`${where}: está vacío.`];
  return tokensIn(text).filter((token) => !tokens.includes(token)).map((token) => `${where}: no existe el dato {${token}}.`);
}

/** Lo que impide publicar. Un borrador se puede guardar incompleto. */
export function publishProblems(id: SiteDocumentId, content: SiteContent): string[] {
  if ('body' in content) {
    const links = [...content.body.matchAll(/\[[^\]\n]*\]\(([^)\n]*)\)/g)].map((match) => match[1]).filter((href) => !isSafeLink(href));
    return [
      ...textProblems(content.intro, 'Introducción', []),
      ...textProblems(content.body, 'Texto', LEGAL_TOKENS),
      ...(content.body && !/^## \S/m.test(content.body) ? ['Texto: necesita al menos un título (una línea que empiece con ##).'] : []),
      ...links.map((href) => `Texto: el enlace «${href}» no es válido. Usa una dirección como /bases o https://…`),
    ];
  }
  if ('questions' in content) {
    if (content.questions.length === 0) return ['Agrega al menos una pregunta.'];
    const seen = new Set<string>();
    return content.questions.flatMap((item, index) => {
      const where = `Pregunta ${index + 1}`;
      const repeated = item.question && seen.has(item.question.toLowerCase());
      seen.add(item.question.toLowerCase());
      return [
        ...textProblems(item.question, where, []),
        ...textProblems(item.answer, `${where}, respuesta`, TEXT_TOKENS),
        ...(repeated ? [`${where}: está repetida.`] : []),
        ...(Boolean(item.linkHref) !== Boolean(item.linkLabel) ? [`${where}: el enlace necesita dirección y texto.`] : []),
        ...(item.linkHref && !isSafeLink(item.linkHref) ? [`${where}: el enlace no es válido. Usa una dirección como /bases o https://…`] : []),
      ];
    });
  }
  return groupsOf(id).flatMap((group) => group.fields.flatMap((def) => [
    ...textProblems(content.fields[def.key], `${group.title}, ${def.label.toLowerCase()}`, [...TEXT_TOKENS, ...(def.tokens ?? [])]),
  ]));
}

export type ContentChange = { label: string; before: string | null; after: string | null };

const describeSections = (sections: SectionState[]) => sections.map(({ id, hidden }) => `${HOME_SECTIONS[id]}${hidden ? ' (oculta)' : ''}`).join(' · ');
const describeQuestion = (item: SiteQuestion) =>
  [item.question, item.answer, HELP_TOPICS.find((topic) => topic.id === item.topic)?.title, item.keywords && `Otras palabras: ${item.keywords}`, item.linkHref && `${item.linkLabel} → ${item.linkHref}`].filter(Boolean).join('\n');

/** Qué cambia para quien visita el sitio: antes y después */
export function contentChanges(id: SiteDocumentId, before: SiteContent, after: SiteContent): ContentChange[] {
  const changes: ContentChange[] = [];
  const compare = (label: string, from: string, to: string) => { if (from !== to) changes.push({ label, before: from, after: to }); };
  if ('body' in before && 'body' in after) {
    compare('Introducción', before.intro, after.intro);
    const [from, to] = [before.body, after.body].map((body) => body.split('\n').filter(Boolean));
    const pending = [...to];
    const removed = from.filter((line) => {
      const at = pending.indexOf(line);
      if (at >= 0) pending.splice(at, 1);
      return at < 0;
    });
    changes.push(...removed.map((line) => ({ label: 'Se quita', before: line, after: null })), ...pending.map((line) => ({ label: 'Se agrega', before: null, after: line })));
    if (removed.length === 0 && pending.length === 0 && before.body !== after.body) changes.push({ label: 'Cambia el orden o la separación de las líneas', before: null, after: null });
  } else if ('questions' in before && 'questions' in after) {
    for (const item of before.questions) {
      const same = after.questions.find((other) => other.id === item.id);
      if (!same) changes.push({ label: 'Se quita una pregunta', before: describeQuestion(item), after: null });
      else compare('Cambia una pregunta', describeQuestion(item), describeQuestion(same));
    }
    for (const item of after.questions) if (!before.questions.some((other) => other.id === item.id)) changes.push({ label: 'Se agrega una pregunta', before: null, after: describeQuestion(item) });
    const order = (list: SiteQuestion[], other: SiteQuestion[]) => list.filter((item) => other.some((row) => row.id === item.id)).map((item) => item.id).join();
    if (order(before.questions, after.questions) !== order(after.questions, before.questions)) changes.push({ label: 'Cambia el orden de las preguntas', before: null, after: null });
  } else if ('fields' in before && 'fields' in after) {
    for (const group of groupsOf(id)) for (const def of group.fields) compare(`${group.title}: ${def.label.toLowerCase()}`, before.fields[def.key], after.fields[def.key]);
    compare('Secciones de la portada', describeSections(before.sections), describeSections(after.sections));
  }
  return changes;
}

export const sameContent = (a: SiteContent, b: SiteContent) => JSON.stringify(a) === JSON.stringify(b);

/** Cambia los datos entre llaves por su valor. Lo que no existe se deja como está. */
export const fillTokens = (text: string, values: Record<string, string>) => text.replace(/\{([^{}\n]*)\}/g, (whole, token: string) => (Object.hasOwn(values, token) ? values[token] : whole));
export const usesTokens = (content: SiteContent) => tokensIn(JSON.stringify(content)).some((token) => Object.hasOwn(TOKENS, token));

/** De una versión guardada a la forma que usan la ayuda y la portada */
export const toFaq = (item: SiteQuestion): FaqItem => ({ question: item.question, answer: item.answer, topic: item.topic, keywords: item.keywords || undefined, link: item.linkHref ? { href: item.linkHref, label: item.linkLabel } : undefined });
