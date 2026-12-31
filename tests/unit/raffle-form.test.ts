import { describe, expect, it } from 'vitest';
import { fromLocalInput, toLocalInput } from '../../src/lib/datetime-input';
import { EMPTY_RAFFLE_FORM, insertInOrder, lockedFields, movePhoto, toRaffleForm, toRaffleInput, validateStep, type RaffleFormState } from '../../src/lib/raffle/form';
import { clearDraft, loadDraft, saveDraft } from '../../src/components/admin/raffle-form/draft-storage';

const now = new Date('2027-01-01T12:00:00Z');
const opts = { reviewHours: 24, now };
const valid: RaffleFormState = {
  ...EMPTY_RAFFLE_FORM, title: 'Moto', prize_description: 'Una moto', ticket_price: '3', min_tickets: '100', min_amount: '250',
  start_date: '2027-01-01T08:00', end_date: '2027-01-10T20:00', draw_date: '2027-01-11T21:00',
};
const fails = (change: Partial<RaffleFormState>, step: Parameters<typeof validateStep>[1]) => Object.keys(validateStep({ ...valid, ...change }, step, opts)).sort();

describe('fechas de los formularios', () => {
  it('son siempre la hora de Ecuador, sin importar el equipo', () => {
    expect(toLocalInput('2027-01-11T02:00:00.000Z')).toBe('2027-01-10T21:00');
    expect(fromLocalInput('2027-01-10T21:00')).toBe('2027-01-11T02:00:00.000Z');
    expect([toLocalInput(null), toLocalInput('x'), fromLocalInput('')]).toEqual(['', '', null]);
  });
});

describe('validateStep', () => {
  it('un formulario completo no tiene errores', () => {
    for (const step of ['premio', 'dinero', 'fechas', 'revisar'] as const) expect(fails({}, step), step).toEqual([]);
  });

  it('cada paso informa solo sus campos y revisar los reúne', () => {
    const empty = { ...EMPTY_RAFFLE_FORM };
    expect(fails(empty, 'premio')).toEqual(['prize_description', 'title']);
    expect(fails(empty, 'dinero')).toEqual(['min_amount', 'min_tickets', 'ticket_price']);
    expect(fails(empty, 'fechas')).toEqual(['draw_date', 'end_date']);
    expect(fails(empty, 'revisar')).toEqual(['draw_date', 'end_date', 'min_amount', 'min_tickets', 'prize_description', 'ticket_price', 'title']);
  });

  it('solo suscriptores no pide precio ni meta', () => {
    expect(fails({ entry_mode: 'subscribers_only', ticket_price: '', min_tickets: '', min_amount: '' }, 'dinero')).toEqual([]);
  });

  it('rechaza cantidades imposibles', () => {
    expect(fails({ ticket_price: '0', min_tickets: '1.5', min_amount: '0', prize_cost: '-1', extra_costs: 'x' }, 'dinero')).toEqual(['extra_costs', 'min_amount', 'min_tickets', 'prize_cost', 'ticket_price']);
    expect(fails({ total_winners: '0', max_entries_per_user: '2.5' }, 'fechas')).toEqual(['max_entries_per_user', 'total_winners']);
  });

  it('pide el margen para revisar pagos y dice cuántas horas', () => {
    expect(validateStep({ ...valid, draw_date: '2027-01-11T20:59' }, 'fechas', opts).draw_date).toMatch(/25 horas/);
    expect(fails({ draw_date: '2027-01-09T20:00' }, 'fechas')).toEqual(['draw_date']);
    expect(fails({ start_date: '2027-01-10T20:00' }, 'fechas')).toEqual(['start_date']);
    expect(fails({ start_date: '', end_date: '2026-12-31T20:00' }, 'fechas')).toEqual(['end_date']);
  });
});

describe('monto del premio', () => {
  const cash = (cash_amount: string) => validateStep({ ...valid, prize_category: 'cash', cash_amount }, 'premio', opts).cash_amount;

  it('vacío es válido', () => {
    expect(cash('')).toBeUndefined();
    expect(cash('  ')).toBeUndefined();
    expect(cash('500')).toBeUndefined();
  });

  it('cero, negativo o texto piden un monto mayor que cero', () => {
    for (const value of ['0', '-5', 'abc']) expect(cash(value), value).toBe('Escribe un monto mayor que cero.');
  });

  it('con otra categoría no se revisa, porque no se envía', () => {
    expect(validateStep({ ...valid, prize_category: 'vehicles', cash_amount: '0' }, 'premio', opts).cash_amount).toBeUndefined();
  });
});

describe('movePhoto', () => {
  const list = ['a', 'b', 'c', 'd'];

  it('mueve hacia ambos lados', () => {
    expect(movePhoto(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(movePhoto(list, 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(movePhoto(list, 1, 0)).toEqual(['b', 'a', 'c', 'd']);
  });

  it('no muta el arreglo original', () => {
    const copy = [...list];
    const moved = movePhoto(list, 0, 3);
    expect(list).toEqual(copy);
    expect(moved).not.toBe(list);
  });

  it('con un destino fuera de rango deja el mismo orden', () => {
    expect(movePhoto(list, 0, -1)).toEqual(list);
    expect(movePhoto(list, 3, 4)).toEqual(list);
    expect(movePhoto(list, 9, 0)).toEqual(list);
    expect(movePhoto(list, 2, 2)).toEqual(list);
  });
});

describe('insertInOrder', () => {
  const at = (...urls: string[]) => urls.map((url) => ({ url }));
  const urls = (list: Array<{ url: string }>) => list.map((item) => item.url);

  it('sin fotos de referencia va al final', () => {
    expect(urls(insertInOrder(at('x'), { url: 'a' }, [], []))).toEqual(['x', 'a']);
  });

  it('una foto elegida antes pero terminada después queda en su lugar', () => {
    // b y c terminaron primero; a (la primera elegida) llega al final y va antes de b
    expect(urls(insertInOrder(at('b', 'c'), { url: 'a' }, [], ['b', 'c']))).toEqual(['a', 'b', 'c']);
    // b llega con a y c ya puestas: va entre las dos
    expect(urls(insertInOrder(at('a', 'c'), { url: 'b' }, ['a'], ['c']))).toEqual(['a', 'b', 'c']);
  });

  it('respeta lo que la persona movió: se ancla a la foto, no a una posición', () => {
    expect(urls(insertInOrder(at('c', 'a'), { url: 'b' }, ['a'], ['c']))).toEqual(['c', 'a', 'b']);
  });

  it('ignora referencias quitadas y no muta', () => {
    const photos = at('a');
    expect(urls(insertInOrder(photos, { url: 'c' }, ['gone', 'a'], []))).toEqual(['a', 'c']);
    expect(photos).toEqual(at('a'));
  });
});

describe('toRaffleInput', () => {
  it('convierte textos a los datos que espera el servidor', () => {
    expect(toRaffleInput(valid)).toMatchObject({ ticket_price: 3, min_tickets: 100, min_amount: 250, total_winners: 1, max_entries_per_user: null, prize_cost: null, end_date: '2027-01-11T01:00:00.000Z' });
    expect(toRaffleInput({ ...valid, entry_mode: 'subscribers_only' })).toMatchObject({ ticket_price: null, min_tickets: null, min_amount: null });
  });

  it('envía las fotos en orden y el monto solo con la categoría de dinero', () => {
    const photos = [{ url: '/api/files/raffle-prizes/a.webp', caption: 'Frente' }, { url: '/api/files/raffle-prizes/b.webp', caption: null }];
    expect(toRaffleInput({ ...valid, photos })).toMatchObject({ photos, cash_amount: null });
    expect(toRaffleInput({ ...valid, prize_category: 'cash', cash_amount: '500' }).cash_amount).toBe(500);
    expect(toRaffleInput({ ...valid, prize_category: 'cash', cash_amount: '' }).cash_amount).toBeNull();
    expect(toRaffleInput({ ...valid, prize_category: 'vehicles', cash_amount: '500' }).cash_amount).toBeNull();
  });
});

describe('toRaffleForm', () => {
  it('al duplicar o editar conserva las fotos y el monto', () => {
    const photos = [{ url: '/api/files/raffle-prizes/a.webp', caption: 'Frente' }];
    const raffle = {
      title: 'Moto', description: null, prize_description: 'Una moto', prize_category: 'cash', photos, cash_amount: 500, start_date: null, end_date: null, draw_date: null,
      entry_mode: 'tickets_only', total_winners: 2, max_entries_per_user: null, ticket_price: 3, min_tickets: 10, min_amount_cents: 2550, prize_cost: null, extra_costs: null, is_trending: false, terms: null,
    };
    expect(toRaffleForm(raffle)).toMatchObject({ photos, cash_amount: '500' });
    expect(toRaffleForm({ ...raffle, photos: [], cash_amount: null })).toMatchObject({ photos: [], cash_amount: '' });
  });

  it('la transparencia solo se afirma si el servidor midió la foto', () => {
    const raffle = {
      title: 'Moto', description: null, prize_description: 'Una moto', prize_category: 'other', cash_amount: null, start_date: null, end_date: null, draw_date: null,
      entry_mode: 'tickets_only', total_winners: 1, max_entries_per_user: null, ticket_price: 3, min_tickets: 10, min_amount_cents: 2550, prize_cost: null, extra_costs: null, is_trending: false, terms: null,
      photos: [
        { url: '/a', caption: null, width: 900, transparent: true },
        { url: '/b', caption: null, width: 900, transparent: false },
        { url: '/c', caption: null, width: null, transparent: false },
      ],
    };
    expect(toRaffleForm(raffle).photos.map((photo) => photo.transparent)).toEqual([true, false, null]);
  });

  it('no envía al servidor más que la dirección y el texto de cada foto', () => {
    expect(toRaffleInput({ ...valid, photos: [{ url: '/a', caption: 'x', transparent: true }] }).photos).toEqual([{ url: '/a', caption: 'x' }]);
  });
});

describe('lockedFields', () => {
  const locked = (status: string, hasParticipants = false) => Object.keys(lockedFields({ status, hasParticipants })).sort();
  const conditions = ['cash_amount', 'entry_mode', 'prize_category', 'prize_description', 'start_date', 'ticket_price'];
  it('coincide con lo que el servidor rechaza en cada estado', () => {
    expect(locked('draft')).toEqual([]);
    expect(locked('active')).toEqual([]);
    expect(locked('active', true)).toEqual(conditions);
    expect(locked('verifying')).toEqual([...conditions, 'end_date'].sort());
    expect(locked('closed', true)).toEqual([...conditions, 'end_date', 'total_winners'].sort());
    expect(locked('drawn', true)).toEqual([...conditions, 'draw_date', 'end_date', 'max_entries_per_user', 'min_amount', 'min_tickets', 'total_winners'].sort());
    expect(lockedFields({ status: 'active', hasParticipants: true }).ticket_price).toMatch(/\.$/);
  });
});

describe('borrador guardado en el navegador', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), removeItem: (key: string) => void data.delete(key), data } as unknown as Storage & { data: Map<string, string> };
  };
  it('devuelve lo guardado, tolera daños y se puede borrar', () => {
    const storage = memory();
    expect(loadDraft(storage)).toBeNull();
    saveDraft(storage, valid);
    expect(loadDraft(storage)).toEqual(valid);
    const [key] = Array.from(storage.data.keys());
    for (const bad of ['{', 'null', '{"version":0,"form":{}}', '{"version":1,"form":{"title":5}}']) {
      storage.data.set(key, bad);
      expect(loadDraft(storage), bad).toBeNull();
    }
    saveDraft(storage, valid);
    clearDraft(storage);
    expect(loadDraft(storage)).toBeNull();
  });
  it('descarta sin error un borrador de la versión 1', () => {
    const storage = memory();
    const { photos: _photos, cash_amount: _cash, ...rest } = valid;
    storage.setItem('tusuerte:sorteo-nuevo', JSON.stringify({ version: 1, form: { ...rest, image_url: null } }));
    expect(loadDraft(storage)).toBeNull();
  });
  it('un borrador con fotos mal formadas se descarta', () => {
    const storage = memory();
    saveDraft(storage, { ...valid, photos: [{ url: '/a.webp', caption: null }] });
    expect(loadDraft(storage)?.photos).toHaveLength(1);
    const [key] = Array.from(storage.data.keys());
    storage.data.set(key, JSON.stringify({ version: 2, form: { ...valid, photos: [{ url: 5 }] } }));
    expect(loadDraft(storage)).toBeNull();
  });
  it('una copia y un sorteo nuevo no se pisan', () => {
    const storage = memory();
    saveDraft(storage, valid);
    saveDraft(storage, { ...valid, title: 'Copia' }, 'abc');
    expect([loadDraft(storage)?.title, loadDraft(storage, 'abc')?.title]).toEqual([valid.title, 'Copia']);
    clearDraft(storage, 'abc');
    expect([loadDraft(storage)?.title, loadDraft(storage, 'abc')]).toEqual([valid.title, null]);
  });
  it('no falla si el navegador no permite guardar', () => {
    const blocked = { getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); }, removeItem: () => { throw new Error(); } } as unknown as Storage;
    expect(() => { saveDraft(blocked, valid); clearDraft(blocked); }).not.toThrow();
    expect(loadDraft(blocked)).toBeNull();
  });
});
