import type { RafflePhoto } from '../../lib/raffle/photos';
import type { SceneColor } from '../../lib/site/scene-colors';
import { PrizeImage } from '../raffles/prize-image';
import { BigTitle } from '../site/big-title';
import { Scene } from '../site/scene';

/** «De cerca»: una pantalla por foto adicional, cada una con su color. Sin texto corto, la foto va sola. */
export function CloseUps({ photos, colors }: { photos: RafflePhoto[]; colors: SceneColor[] }) {
  if (photos.length === 0) return null;
  return (
    // Con una sola foto no hay nada que cambiar: la pantalla no se queda quieta
    <Scene color={colors[0]} pin={photos.length > 1 ? 2 : undefined} className="close-ups">
      <div>
        {photos.map((photo, index) => (
          <figure key={photo.url} data-step data-color={colors[index]} className="close-up" data-alone={photo.caption ? undefined : ''}>
            <div className="close-up-photo" data-transparent={photo.transparent ? '' : undefined}>
              <PrizeImage url={photo.url} width={photo.width} height={photo.height} alt={photo.caption ? '' : `Otra foto del premio, ${index + 2}`} sizes={photo.caption ? '(max-aspect-ratio: 1/1) 130vw, 65vw' : '(max-aspect-ratio: 1/1) 130vw, 95vw'} />
            </div>
            {photo.caption && <figcaption><BigTitle>{photo.caption}</BigTitle></figcaption>}
          </figure>
        ))}
      </div>
    </Scene>
  );
}
