import { describe, expect, it } from 'vitest';
import { sceneColors } from '../../src/lib/site/scene-colors';

describe('colores de las escenas', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])('%i escenas entre naranja y noche', (count) => {
    const colors = sceneColors(count, 'orange', 'night');
    expect(colors).toHaveLength(count);
    colors.forEach((color, index) => expect(color).not.toBe(colors[index + 1]));
    if (count === 0) return;
    expect(colors[0]).toBe('orange');
    expect(colors.at(-1)).not.toBe('night');
  });

  it('cumple con cualquier inicio y final', () => {
    const all = ['orange', 'night', 'sky', 'gold', 'paper'] as const;
    for (const start of all) for (const end of [...all, undefined]) for (let count = 2; count <= 11; count += 1) {
      const colors = sceneColors(count, start, end);
      expect(colors).toHaveLength(count);
      expect(colors[0]).toBe(start);
      expect(colors.at(-1)).not.toBe(end);
      colors.forEach((color, index) => expect(color).not.toBe(colors[index + 1]));
    }
  });
});
