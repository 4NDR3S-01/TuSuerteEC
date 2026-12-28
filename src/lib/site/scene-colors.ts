export type SceneColor = 'orange' | 'night' | 'sky' | 'gold' | 'paper';

/** Orden en que se suceden los colores; dos vecinos siempre contrastan */
const CYCLE: SceneColor[] = ['orange', 'night', 'sky', 'gold', 'paper'];

/** Color de cada escena, sin repetir el anterior. La última tampoco repite `end`, el color de lo que viene después. */
export function sceneColors(count: number, start: SceneColor, end?: SceneColor): SceneColor[] {
  const first = CYCLE.indexOf(start);
  const colors = Array.from({ length: count }, (_, index) => CYCLE[(first + index) % CYCLE.length]);
  if (count > 1 && colors[count - 1] === end) colors[count - 1] = CYCLE[(first + count) % CYCLE.length];
  return colors;
}
