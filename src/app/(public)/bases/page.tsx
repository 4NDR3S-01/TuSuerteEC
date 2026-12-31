import type { Metadata } from "next";
import Link from "next/link";
import { getRaffleSettings } from "../../../lib/settings";
import { ContactLine, LegalPage, Organizer } from "../../../components/legal/legal-page";

export const metadata: Metadata = { title: "Bases generales de los sorteos", alternates: { canonical: "/bases" } };

const days = (value: number) => `${value} ${value === 1 ? "día" : "días"}`;

export default async function RulesPage() {
  const { reviewHours, postponeDays, claimDays } = await getRaffleSettings();
  return (
    <LegalPage
      current="/bases"
      title="Bases generales de los sorteos"
      intro="Estas bases aplican a todos los sorteos publicados en TuSuerte. Cada sorteo puede agregar condiciones propias, que se muestran en su página."
    >
      <h2>1. Organizador</h2>
      <p>Los sorteos son organizados por <Organizer />.</p>

      <h2>2. Participantes</h2>
      <p>Pueden participar personas mayores de 18 años, residentes o con cédula ecuatoriana, con una cuenta registrada a su nombre.</p>
      <p>Una cuenta suspendida no puede comprar boletos, pero conserva los que ya tiene: participa con ellos y puede aceptar un premio o recibir una devolución.</p>
      <p>Quienes trabajan en el equipo de TuSuerte no pueden comprar boletos ni planes. Si alguien se une al equipo, conserva los boletos que ya había pagado.</p>
      <p>Antes del cierre podemos excluir de un sorteo a quien use comprobantes falsos, suplante a otra persona o incumpla estas bases. Le avisamos el motivo y, si su dinero llegó y corresponde, se lo devolvemos. Los boletos excluidos no cuentan para la meta ni participan.</p>

      <h2>3. Formas de participar</h2>
      <ul>
        <li><strong>Compra de boletos:</strong> cada boleto aprobado tiene un número correlativo único dentro del sorteo y equivale a una oportunidad.</li>
        <li><strong>Suscripción:</strong> las personas con un plan activo reciben una participación automática en los sorteos que admiten suscriptores, hasta el límite de sorteos simultáneos de su plan.</li>
        <li>La modalidad de cada sorteo (solo boletos, solo suscriptores o ambas) se indica en su página. En sorteos solo para suscriptores no se venden boletos.</li>
      </ul>

      <h2>4. Fechas</h2>
      <p>Cada sorteo publica su fecha de apertura, de cierre de participación y de ejecución. Las fechas solo pueden postergarse, nunca adelantarse, y cualquier cambio se publica en la página del sorteo.</p>
      <p>Al terminar la participación revisamos los pagos enviados a tiempo; el plazo previsto es de {reviewHours} horas. Un pago enviado antes del cierre y aprobado en la revisión recibe sus boletos. Si la revisión tarda más, el sorteo espera y la nueva hora se publica en su página.</p>
      <p>Los plazos de estas bases son los que se aplican a los sorteos que se publiquen desde ahora. Si los cambiamos, los sorteos ya publicados conservan los suyos.</p>

      <h2>5. Meta mínima y postergación</h2>
      <ul>
        <li>Un sorteo con venta de boletos puede tener una meta mínima de boletos vendidos y otra de dinero recibido, sin contar descuentos ni devoluciones. Si tiene las dos, deben cumplirse ambas. Su página muestra el porcentaje de la que va más atrasada; no existe un máximo de boletos por sorteo.</li>
        <li>Si al terminar la revisión no se alcanza la meta, o no hay participaciones válidas, el sorteo se posterga una sola vez, por {days(postponeDays)}. Los boletos emitidos siguen siendo válidos.</li>
        <li>Si en la nueva fecha tampoco se alcanza, el sorteo se cancela y devolvemos el dinero de todos los boletos pagados.</li>
      </ul>

      <h2>6. Cierre y selección de ganadores</h2>
      <ol>
        <li>Al terminar la revisión, la lista de boletos queda fija, sin los excluidos, y se publica su huella SHA-256 junto con el compromiso (huella SHA-256) de una semilla secreta de 256 bits.</li>
        <li>Al menos una hora después, en la fecha del sorteo, el sistema revela la semilla y calcula los ganadores con el algoritmo público descrito en la página de resultados (<em>sha256-v2</em>, o <em>sha256-v1</em> en los sorteos publicados antes). Si el sistema no pudiera hacerlo a su hora, un administrador puede iniciar el mismo cálculo, con la misma semilla y la misma lista.</li>
        <li>Cualquier persona puede repetir el cálculo en la página de <Link href="/resultados">resultados</Link> y comprobar que la semilla y la lista de boletos coinciden con lo publicado al cierre.</li>
        <li>Si el sistema detecta que la lista de boletos cambió después del cierre, el sorteo se detiene y se revisa antes de continuar.</li>
      </ol>

      <h2>7. Publicación de resultados</h2>
      <p>Los resultados se publican con el nombre abreviado de cada ganador (nombre y la inicial del apellido) y su número de boleto. Solo publicaremos fotos o testimonios con autorización expresa del ganador.</p>

      <h2>8. Aceptación, suplentes y entrega del premio</h2>
      <ul>
        <li>El ganador recibe un aviso y tiene {days(claimDays)} para aceptar el premio desde su cuenta. También puede aceptarlo al ser contactado por nuestro equipo, que lo dejará registrado.</li>
        <li>Antes de que termine el plazo enviamos un último aviso con 24 horas. Si no pudimos avisarle a tiempo, ampliamos el plazo.</li>
        <li>Si no responde en el plazo, renuncia o es descalificado por incumplir estas bases, el premio pasa a un suplente, con un plazo nuevo de {days(claimDays)}. El suplente es el siguiente boleto que resulta del mismo cálculo del sorteo.</li>
        <li>Quien pierde un puesto queda excluido de ese premio con todos sus boletos: el suplente siempre es otra persona. Sus demás boletos siguen participando por los otros premios del mismo sorteo. Los sorteos publicados antes de esta regla, marcados como <em>sha256-v1</em>, conservan la anterior: el suplente es el siguiente boleto, sea de quien sea.</li>
        <li>Los reemplazos se publican en la página de resultados con el número de boleto y el motivo, sin el nombre de quien perdió el puesto. Si no quedan boletos de otra persona, el premio se declara desierto.</li>
        <li>Para entregar el premio verificaremos su identidad con la cédula registrada.</li>
        <li>Los impuestos que la ley disponga sobre premios se aplicarán conforme a la normativa vigente.</li>
      </ul>

      <h2>9. Pausa o cancelación</h2>
      <p>Podemos poner un sorteo en pausa para revisar un problema; mientras dure, no se venden boletos ni se realiza el sorteo, y no corren los plazos para aceptar premios. Si un sorteo se cancela, publicaremos el motivo en su página y se devolverá el valor de los boletos según la <Link href="/reembolsos">política de reembolsos</Link>.</p>

      <h2>10. Consultas</h2>
      <p>Para consultas o reclamos sobre un sorteo, escríbenos <ContactLine />.</p>
    </LegalPage>
  );
}
