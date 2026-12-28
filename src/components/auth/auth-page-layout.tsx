import type { ReactNode } from 'react';
import { loadHomeRaffles, type PublicRaffle } from '../../lib/queries/public';
import { BigTitle } from '../site/big-title';
import { Scene } from '../site/scene';
import { AuthStage } from './auth-stage';

/** Lo máximo que el formulario espera por el premio */
const PRIZE_WAIT_MS = 1000;

/** El premio acompaña: si la consulta falla o tarda, la página sale sin él */
async function loadStageRaffle(): Promise<PublicRaffle | null> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), PRIZE_WAIT_MS); });
  const prize = loadHomeRaffles(new Date())
    .then(({ featured }) => featured)
    .catch((error) => {
      console.error('[acceso] no se pudo cargar el premio destacado', error);
      return null;
    });
  return Promise.race([prize, late]).finally(() => clearTimeout(timer));
}

type AuthPageLayoutProps = {
  title: string;
  description?: string;
  children: ReactNode;
};

/**
 * Páginas de acceso: el premio es el cuerpo del boleto y el formulario, su talón.
 * El formulario va primero en el HTML; el CSS pone el premio a la izquierda, o arriba en el celular.
 */
export async function AuthPageLayout({ title, description, children }: AuthPageLayoutProps) {
  const raffle = await loadStageRaffle();
  return (
    <Scene color="paper" className="auth">
      <div className="auth-side">
        <div className="auth-content">
          <BigTitle as="h1">{title}</BigTitle>
          {description && <p className="auth-lead">{description}</p>}
          {children}
        </div>
      </div>
      <AuthStage raffle={raffle} />
    </Scene>
  );
}
