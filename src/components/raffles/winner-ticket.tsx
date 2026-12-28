import type { CSSProperties, ReactNode } from 'react';
import { widestWord } from '../../lib/site/title-scale';

type Props = {
  /** Sin boleto, el puesto quedó desierto */
  ticket: string | null;
  /** Siempre abreviado: quien usa el componente ya no tiene el nombre completo */
  name: string;
  /** Puesto, cuando hay más de un ganador */
  label?: string;
  /** Estado del premio */
  children?: ReactNode;
};

/** El boleto ganador en papel: el número ocupa el cuerpo y el talón dice de quién es */
export function WinnerTicket({ ticket, name, label, children }: Props) {
  const text = ticket ?? 'Desierto';
  return (
    <div className="winner-ticket">
      <div className="winner-ticket-body">
        {label && <p className="winner-ticket-label">{label}</p>}
        <p className="ticket-number" style={{ '--length': text.length } as CSSProperties}>{text}</p>
      </div>
      <div className="winner-ticket-stub">
        <p className="winner-ticket-name" style={{ '--word': widestWord(name).toFixed(2) } as CSSProperties}>{name}</p>
        {children}
      </div>
    </div>
  );
}
