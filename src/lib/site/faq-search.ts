type Searchable = { question: string; answer: string; keywords?: string };

/** Palabras que no dicen qué se busca */
const FILLER = new Set('a al como con cual cuando cuanto de del donde el en es la las le lo los me mi mis no o para por que se si su sus tu tus un una y ya'.split(' '));

const plain = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const words = (value: string): string[] => plain(value).match(/[a-z0-9]+/g) ?? [];
/** Quita el plural: «devoluciones» encuentra «devolución» */
const root = (word: string) => (word.length > 5 ? word.replace(/(?<=[^aeiou])es$|s$/, '') : word.length > 3 ? word.replace(/s$/, '') : word);

/** Preguntas que contienen todas las palabras buscadas; primero las que las tienen en el título */
export function searchFaqs<T extends Searchable>(entries: ReadonlyArray<T>, query: string): T[] {
  const typed = words(query);
  const useful = typed.filter((word) => !FILLER.has(word));
  const terms = (useful.length > 0 ? useful : typed).map(root);
  if (terms.length === 0) return [...entries];

  // Una palabra coincide desde su comienzo: «gano» no debe encontrar «organo»
  const has = (text: string, term: string) => words(text).some((word) => word.startsWith(term));
  return entries
    .filter((entry) => terms.every((term) => has(`${entry.question} ${entry.keywords ?? ''} ${entry.answer}`, term)))
    .map((entry) => ({ entry, score: terms.reduce((sum, term) => sum + (has(entry.question, term) ? 2 : has(entry.keywords ?? '', term) ? 1 : 0), 0) }))
    .sort((a, b) => b.score - a.score)
    .map(({ entry }) => entry);
}
