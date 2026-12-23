import { describe, expect, it } from 'vitest';
import { FILM, SCENES, colorsAt, copyAt, frameAt, loadOrder, timeAt } from '../../src/lib/film';

describe('película de la portada', () => {
  it('el desplazamiento recorre todos los cuadros y nunca se sale', () => {
    const { frames } = FILM.views.pc;
    expect([frameAt(timeAt(-1), frames), frameAt(timeAt(0), frames), frameAt(timeAt(1), frames), frameAt(timeAt(9), frames)]).toEqual([0, 0, frames - 1, frames - 1]);
  });

  it('en el tramo de cada escena solo se lee su texto', () => {
    SCENES.forEach((scene, index) => {
      const middle = (scene.from + scene.to) / 2;
      expect(SCENES.map((_, other) => copyAt(middle, other).opacity)).toEqual(SCENES.map((_, other) => (other === index ? 1 : 0)));
    });
    expect([copyAt(1, 0).opacity, copyAt(240, 4).opacity]).toEqual([1, 1]);
  });

  it('nunca hay dos textos superpuestos', () => {
    for (let time = 1; time <= 240; time += 0.5) {
      expect(SCENES.filter((_, index) => copyAt(time, index).opacity > 0).length, String(time)).toBeLessThanOrEqual(1);
    }
  });

  it('el texto es claro solo sobre fondos oscuros', () => {
    expect(SCENES.map((scene) => colorsAt(scene.still, 'light').dark)).toEqual([false, false, false, true, false]);
    expect(SCENES.map((scene) => colorsAt(scene.still, 'dark').dark)).toEqual([false, true, true, true, false]);
  });

  it('entre dos escenas el color nuevo crece desde cero hasta cubrir la pantalla', () => {
    const [night, prize] = [SCENES[3], SCENES[4]];
    expect(colorsAt(night.to, 'light').cover).toBe(0);
    expect(colorsAt(prize.from, 'light')).toMatchObject({ field: '#f2c13f', cover: 0 });
    const middle = colorsAt((night.to + prize.from) / 2, 'light');
    expect(middle).toMatchObject({ field: '#0d1b45', next: '#f2c13f' });
    expect(middle.cover).toBeCloseTo(0.5);
  });

  it('descarga cada cuadro una sola vez, empezando por los espaciados', () => {
    const order = loadOrder(120);
    expect(order).toHaveLength(120);
    expect(new Set(order).size).toBe(120);
    expect(order.slice(0, 4)).toEqual([0, 119, 12, 24]);
  });
});
