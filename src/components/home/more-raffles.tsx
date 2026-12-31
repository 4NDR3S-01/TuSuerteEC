import Link from 'next/link';
import type { PublicRaffle } from '../../lib/queries/public';
import type { SceneColor } from '../../lib/site/scene-colors';
import { RaffleTicket } from '../raffles/raffle-ticket';
import { BigTitle } from '../site/big-title';
import { SCENE_WRAP, Scene } from '../site/scene';

/** Los demás sorteos: cada uno es la foto de su premio con el boleto encima */
export function MoreRaffles({ title, raffles, color, now }: { title: string; raffles: PublicRaffle[]; color: SceneColor; now: Date }) {
  if (raffles.length === 0) return null;
  return (
    <Scene id="sorteos" color={color}>
      <div className={SCENE_WRAP}>
        <BigTitle className="more-title">{title}</BigTitle>
        <ul className="more-raffles">
          {raffles.map((raffle) => <li key={raffle.id} data-reveal="rise"><RaffleTicket raffle={raffle} now={now} /></li>)}
        </ul>
        <Link href="/sorteos" className="mt-8 inline-flex min-h-11 items-center text-lg font-bold underline underline-offset-4">Buscar y filtrar sorteos</Link>
      </div>
    </Scene>
  );
}
