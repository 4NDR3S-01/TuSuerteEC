/** Película de la portada (design/pelicula). Los tiempos van de 1 a 240, como en Blender. */
export const FILM = {
  start: 1,
  end: 240,
  views: { pc: { path: '/pelicula/v1/pc', frames: 180, width: 1280, height: 720 }, movil: { path: '/pelicula/v1/movil', frames: 120, width: 720, height: 864 } },
} as const;
export type FilmView = keyof typeof FILM.views;

/** Tramo en que se lee cada texto, y el instante que mejor lo ilustra cuando la película no se reproduce */
export const SCENES = [
  { from: 1, to: 46, still: 1 },
  { from: 55, to: 95, still: 90 },
  { from: 103, to: 141, still: 136 },
  { from: 150, to: 196, still: 172 },
  { from: 207, to: 240, still: 240 },
] as const;

/** Color del fondo en cada escena; el de la siguiente se expande desde el boleto */
const FIELDS = {
  light: ['#ff7a1a', '#cddbff', '#edf1fb', '#0d1b45', '#f2c13f'],
  dark: ['#ff7a1a', '#1c2f6e', '#17245a', '#050a1f', '#f2c13f'],
};
const DARK = new Set(['#0d1b45', '#1c2f6e', '#17245a', '#050a1f']);
export type FilmTheme = keyof typeof FIELDS;

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

export const timeAt = (progress: number) => FILM.start + clamp(progress) * (FILM.end - FILM.start);
export const progressAt = (time: number) => (time - FILM.start) / (FILM.end - FILM.start);
export const frameAt = (time: number, frames: number) => Math.round(clamp(progressAt(time)) * (frames - 1));

/** Fondo en un instante: `next` ya cubre la parte `cover` (0 a 1) de la pantalla. `dark` indica si el texto va en claro. */
export function colorsAt(time: number, theme: FilmTheme): { field: string; next: string; cover: number; dark: boolean } {
  const fields = FIELDS[theme];
  const after = SCENES.findIndex((scene) => time < scene.from);
  const last = after < 0 ? SCENES.length - 1 : after - 1;
  const next = fields[Math.min(last + 1, SCENES.length - 1)];
  const cover = after < 0 ? 0 : clamp((time - SCENES[last].to) / (SCENES[after].from - SCENES[last].to));
  return { field: fields[last], next, cover, dark: DARK.has(cover > 0.35 ? next : fields[last]) };
}

/** Qué tan visible está cada texto (0 a 1) y hacia dónde se mueve al entrar o salir */
export function copyAt(time: number, index: number): { opacity: number; shift: number } {
  const { from, to } = SCENES[index];
  const FADE = 4;
  const entering = index === 0 ? 1 : clamp((time - from + FADE) / FADE);
  const leaving = index === SCENES.length - 1 ? 0 : clamp((time - to) / FADE);
  return { opacity: entering * (1 - leaving), shift: (1 - entering) - leaving };
}

/** Orden de descarga: primero cuadros espaciados, para que la película funcione enseguida, y luego los intermedios */
export function loadOrder(frames: number): number[] {
  const order = new Set<number>([0, frames - 1]);
  for (const step of [12, 6, 3, 1]) for (let i = 0; i < frames; i += step) order.add(i);
  return Array.from(order);
}
