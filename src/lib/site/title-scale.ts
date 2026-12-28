export type TitleScale = 'xl' | 'lg' | 'md' | 'sm';

const LIMITS: Array<{ scale: TitleScale; total: number; word: number }> = [
  { scale: 'xl', total: 18, word: 9 },
  { scale: 'lg', total: 30, word: 12 },
  { scale: 'md', total: 48, word: 17 },
];

const words = (title: string) => title.trim().split(/\s+/);

/** Tamaño del título según su largo total y su palabra más larga */
export function titleScale(title: string): TitleScale {
  const parts = words(title);
  const total = parts.join(' ').length;
  const longest = Math.max(...parts.map((word) => word.length));
  return LIMITS.find((limit) => total <= limit.total && longest <= limit.word)?.scale ?? 'sm';
}

/** Ancho aproximado de un texto en una sola línea, en em */
export const textWidth = (text: string) => Array.from(text).reduce((sum, letter) => sum + (/[\p{Lu}mw@]/u.test(letter) ? 0.9 : 0.68), 0);

/** Ancho aproximado de la palabra más ancha, en em: el CSS lo usa para que ninguna palabra se parta */
export const widestWord = (title: string) => Math.max(...words(title).map(textWidth));
