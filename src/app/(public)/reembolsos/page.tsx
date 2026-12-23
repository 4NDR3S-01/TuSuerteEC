import type { Metadata } from "next";
import { ContactLine, LegalPage } from "../../../components/legal/legal-page";

export const metadata: Metadata = { title: "Política de reembolsos", alternates: { canonical: "/reembolsos" } };

export default function RefundsPage() {
  return (
    <LegalPage
      current="/reembolsos"
      title="Política de reembolsos"
      intro="Aquí explicamos en qué casos devolvemos el dinero y cómo recibirlo."
    >
      <h2>1. Cuándo devolvemos el dinero</h2>
      <ul>
        <li>El sorteo se canceló, por ejemplo por no alcanzar su meta mínima después de la postergación.</li>
        <li>Recibimos tu dinero, pero no pudimos aceptar el pago o emitir tus boletos.</li>
        <li>Pagaste dos veces por error el mismo pedido, o pagaste un monto mayor al indicado.</li>
      </ul>

      <h2>2. Cuándo no aplica</h2>
      <ul>
        <li>Boletos ya emitidos en un sorteo que se realizó normalmente.</li>
        <li>Pagos rechazados por comprobantes falsos, alterados o de terceros sin autorización.</li>
        <li>Planes cuyo período ya está en curso, salvo error nuestro.</li>
      </ul>

      <h2>3. Cómo recibirlo</h2>
      <p>Si el sorteo se cancela, o si rechazamos un pago cuyo dinero sí recibimos, creamos la devolución sin que tengas que pedirla. Te avisaremos para que indiques la cuenta bancaria desde el detalle del pago, en «Mis boletos y pagos».</p>
      <p>En los demás casos, escríbenos <ContactLine /> indicando tu cédula, el sorteo o plan y la referencia del comprobante. La cuenta bancaria debe estar a nombre del titular de la cuenta en TuSuerte.</p>

      <h2>4. Plazos</h2>
      <p>Hacemos la transferencia después de que registres tu cuenta. Al completarla verás la referencia y el comprobante en el detalle del pago. Si no registras una cuenta, te lo recordaremos y la devolución seguirá pendiente: no caduca por sí sola.</p>
    </LegalPage>
  );
}
