import type { ReactNode } from 'react';
import styles from './error-page.module.css';

type ErrorPageProps = {
  title: string;
  message: string;
  /** Número grande sobre el título, como el de un boleto */
  code?: string;
  tone: 'orange' | 'sky';
  /** La salida principal: un enlace o un botón, que es el talón del boleto */
  action: ReactNode;
  /** Otras salidas */
  children?: ReactNode;
};

/**
 * Pantalla de error o de página no encontrada: un boleto con el talón a medio arrancar, y el talón es la salida.
 * No consulta nada ni depende de site.css: también se ve fuera del sitio público y con la base caída.
 */
export function ErrorPage({ title, message, code, tone, action, children }: Readonly<ErrorPageProps>) {
  return (
    <section className={styles.screen} data-tone={tone}>
      <div className={styles.ticket}>
        <div className={styles.body}>
          {code && <p className={`ticket-number ${styles.code}`} aria-hidden>{code}</p>}
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.message}>{message}</p>
        </div>
        <div className={styles.stub}>{action}</div>
      </div>
      {children && <div className={styles.links}>{children}</div>}
    </section>
  );
}
