/**
 * Textos legales de fábrica: valen hasta que se publique otra versión desde Sitio web.
 *
 * `## ` es un título, `- ` una lista, `1. ` una lista numerada y cada línea suelta un párrafo.
 * Dentro de la línea: **negrita**, *cursiva*, [texto](/enlace) y los datos entre llaves, que salen de Ajustes.
 */
export const LEGAL_TEXTS = {
  terminos: {
    updatedAt: '2026-12-31T12:00:00-05:00',
    intro: 'Estos términos regulan el uso de la plataforma TuSuerte. Al crear una cuenta declaras que los leíste y aceptas.',
    body: `## 1. Quién opera la plataforma
La plataforma es operada por {organizador}. Puedes contactarnos {contacto}.

## 2. Requisitos para usar la plataforma
- Ser mayor de 18 años y tener cédula de identidad ecuatoriana válida.
- Registrar datos verdaderos. Cada persona puede tener una sola cuenta.
- Mantener la confidencialidad de tu contraseña. Las acciones hechas desde tu cuenta se consideran tuyas.

## 3. Participación y pagos
- Los pagos se realizan por transferencia bancaria o código QR a las cuentas que aparecen dentro de tu sesión. No aceptamos pagos por otros medios ni solicitados por mensajes privados.
- Antes de pagar ves el total exacto. Los boletos se emiten cuando nuestro equipo verifica el comprobante; hasta entonces el pago queda "en revisión".
- Un comprobante solo puede usarse una vez. Enviar comprobantes falsos, alterados o ajenos causa el rechazo del pago y puede llevar a la suspensión de la cuenta.
- Las condiciones de cada sorteo (precio, fechas, ganadores, máximo por persona) se publican en su página y no cambian en perjuicio de quienes ya participan.
- Un sorteo puede postergarse una vez o cancelarse si no alcanza su meta mínima, como explican las [bases](/bases). Si se cancela, devolvemos el dinero de los boletos.

## 4. Planes de suscripción
Los planes se pagan por período (mes o año) de forma manual y dan participación automática en los sorteos para suscriptores durante su vigencia. No hay renovación ni cobro automático. Al vencer, conservas las participaciones que ya tenías.
Si renuevas tu plan o pagas otro antes de que venza el actual, el nuevo período empieza al terminar el actual: no pierdes los días que ya pagaste.

## 5. Códigos de descuento y referidos
Los códigos tienen vigencia, alcance y límite de usos indicados al aplicarlos. Los códigos de referidos son personales e intransferibles y se entregan cuando la persona invitada completa su primer pago aprobado. Podemos anular códigos obtenidos de forma fraudulenta.

## 6. Suspensión de cuentas
Podemos suspender cuentas ante fraude, suplantación de identidad, uso de comprobantes falsos o incumplimiento de estos términos. Una cuenta suspendida no puede comprar, pero conserva sus boletos, sus premios y sus devoluciones. La suspensión conserva el historial de pagos y boletos para fines de auditoría.

## 7. Responsabilidad
Hacemos lo razonable para que la plataforma funcione sin interrupciones y de forma segura, pero no garantizamos disponibilidad continua. Los sorteos se rigen por sus [bases](/bases).

## 8. Datos personales
Tratamos tus datos según la [política de privacidad](/privacidad), conforme a la Ley Orgánica de Protección de Datos Personales.

## 9. Cambios a estos términos
Si cambiamos estos términos, publicaremos la nueva versión con su fecha. Los cambios no afectan a los sorteos que ya estén abiertos.

## 10. Ley aplicable
Estos términos se rigen por las leyes de la República del Ecuador. Antes de acudir a otras instancias, te pedimos escribirnos para buscar una solución.`,
  },
  bases: {
    updatedAt: '2026-12-31T12:00:00-05:00',
    intro: 'Estas bases aplican a todos los sorteos publicados en TuSuerte. Cada sorteo puede agregar condiciones propias, que se muestran en su página.',
    body: `## 1. Organizador
Los sorteos son organizados por {organizador}.

## 2. Participantes
Pueden participar personas mayores de 18 años, residentes o con cédula ecuatoriana, con una cuenta registrada a su nombre.
Una cuenta suspendida no puede comprar boletos, pero conserva los que ya tiene: participa con ellos y puede aceptar un premio o recibir una devolución.
Quienes trabajan en el equipo de TuSuerte no pueden comprar boletos ni planes. Si alguien se une al equipo, conserva los boletos que ya había pagado.
Antes del cierre podemos excluir de un sorteo a quien use comprobantes falsos, suplante a otra persona o incumpla estas bases. Le avisamos el motivo y, si su dinero llegó y corresponde, se lo devolvemos. Los boletos excluidos no cuentan para la meta ni participan.

## 3. Formas de participar
- **Compra de boletos:** cada boleto aprobado tiene un número correlativo único dentro del sorteo y equivale a una oportunidad.
- **Suscripción:** las personas con un plan activo reciben una participación automática en los sorteos que admiten suscriptores, hasta el límite de sorteos simultáneos de su plan.
- La modalidad de cada sorteo (solo boletos, solo suscriptores o ambas) se indica en su página. En sorteos solo para suscriptores no se venden boletos.

## 4. Fechas
Cada sorteo publica su fecha de apertura, de cierre de participación y de ejecución. Las fechas solo pueden postergarse, nunca adelantarse, y cualquier cambio se publica en la página del sorteo.
Al terminar la participación revisamos los pagos enviados a tiempo; el plazo previsto es de {horas_de_revision}. Un pago enviado antes del cierre y aprobado en la revisión recibe sus boletos. Si la revisión tarda más, el sorteo espera y la nueva hora se publica en su página.
Los plazos de estas bases son los que se aplican a los sorteos que se publiquen desde ahora. Si los cambiamos, los sorteos ya publicados conservan los suyos.

## 5. Meta mínima y postergación
- Un sorteo con venta de boletos puede tener una meta mínima de boletos vendidos y otra de dinero recibido, sin contar descuentos ni devoluciones. Si tiene las dos, deben cumplirse ambas. Su página muestra el porcentaje de la que va más atrasada; no existe un máximo de boletos por sorteo.
- Si al terminar la revisión no se alcanza la meta, o no hay participaciones válidas, el sorteo se posterga una sola vez, por {dias_de_postergacion}. Los boletos emitidos siguen siendo válidos.
- Si en la nueva fecha tampoco se alcanza, el sorteo se cancela y devolvemos el dinero de todos los boletos pagados.

## 6. Cierre y selección de ganadores
1. Al terminar la revisión, la lista de boletos queda fija, sin los excluidos, y se publica su huella SHA-256 junto con el compromiso (huella SHA-256) de una semilla secreta de 256 bits.
1. Al menos una hora después, en la fecha del sorteo, el sistema revela la semilla y calcula los ganadores con el algoritmo público descrito en la página de resultados (*sha256-v2*, o *sha256-v1* en los sorteos publicados antes). Si el sistema no pudiera hacerlo a su hora, un administrador puede iniciar el mismo cálculo, con la misma semilla y la misma lista.
1. Cualquier persona puede repetir el cálculo en la página de [resultados](/resultados) y comprobar que la semilla y la lista de boletos coinciden con lo publicado al cierre.
1. Si el sistema detecta que la lista de boletos cambió después del cierre, el sorteo se detiene y se revisa antes de continuar.

## 7. Publicación de resultados
Los resultados se publican con el nombre abreviado de cada ganador (nombre y la inicial del apellido) y su número de boleto. Solo publicaremos fotos o testimonios con autorización expresa del ganador.

## 8. Aceptación, suplentes y entrega del premio
- El ganador recibe un aviso y tiene {dias_para_aceptar} para aceptar el premio desde su cuenta. También puede aceptarlo al ser contactado por nuestro equipo, que lo dejará registrado.
- Antes de que termine el plazo enviamos un último aviso con 24 horas. Si no pudimos avisarle a tiempo, ampliamos el plazo.
- Si no responde en el plazo, renuncia o es descalificado por incumplir estas bases, el premio pasa a un suplente, con un plazo nuevo de {dias_para_aceptar}. El suplente es el siguiente boleto que resulta del mismo cálculo del sorteo.
- Quien pierde un puesto queda excluido de ese premio con todos sus boletos: el suplente siempre es otra persona. Sus demás boletos siguen participando por los otros premios del mismo sorteo. Los sorteos publicados antes de esta regla, marcados como *sha256-v1*, conservan la anterior: el suplente es el siguiente boleto, sea de quien sea.
- Los reemplazos se publican en la página de resultados con el número de boleto y el motivo, sin el nombre de quien perdió el puesto. Si no quedan boletos de otra persona, el premio se declara desierto.
- Para entregar el premio verificaremos su identidad con la cédula registrada.
- Los impuestos que la ley disponga sobre premios se aplicarán conforme a la normativa vigente.

## 9. Pausa o cancelación
Podemos poner un sorteo en pausa para revisar un problema; mientras dure, no se venden boletos ni se realiza el sorteo, y no corren los plazos para aceptar premios. Si un sorteo se cancela, publicaremos el motivo en su página y se devolverá el valor de los boletos según la [política de reembolsos](/reembolsos).

## 10. Consultas
Para consultas o reclamos sobre un sorteo, escríbenos {contacto}.`,
  },
  privacidad: {
    updatedAt: '2026-12-22T12:00:00-05:00',
    intro: 'Explicamos qué datos personales tratamos, para qué y cuáles son tus derechos según la Ley Orgánica de Protección de Datos Personales del Ecuador (LOPDP).',
    body: `## 1. Responsable del tratamiento
{organizador}. Contacto para temas de privacidad: {contacto}.

## 2. Datos que tratamos
- **Identificación y contacto:** nombre, cédula, correo, teléfono, ciudad, parroquia y dirección.
- **Participación:** boletos, sorteos, planes, pagos, comprobantes y referencias de transacción.
- **Devoluciones:** banco, tipo y número de cuenta, solo si tenemos que devolverte dinero. El número se guarda cifrado.
- **Seguridad:** registros de acceso y de acciones sensibles (por ejemplo, dirección IP al iniciar sesión).
No almacenamos datos de tarjetas: los pagos se hacen por transferencia o QR fuera de la plataforma.

## 3. Finalidades y base legal
- Gestionar tu cuenta, tus participaciones y la entrega de premios (ejecución del contrato).
- Verificar pagos y prevenir fraude, incluida la identificación con cédula (interés legítimo y obligación legal).
- Transferirte las devoluciones que correspondan (ejecución del contrato).
- Publicar resultados con tu nombre abreviado y número de boleto (ejecución de las bases y transparencia del sorteo).
- Enviarte avisos dentro de la app y por correo sobre tus pagos, premios, devoluciones y sorteos (ejecución del contrato). Puedes elegir en Configuración qué correos no esenciales recibir. Las comunicaciones promocionales solo con tu consentimiento, que puedes retirar en Configuración.

## 4. Quién accede a tus datos
Solo el personal autorizado: el equipo de pagos ve tus comprobantes y el equipo de premios tus datos de contacto si ganas. Solo los administradores ven la cuenta bancaria de una devolución, y cada consulta queda registrada. No vendemos tus datos. Podemos compartirlos con autoridades cuando la ley lo exija.

## 5. Conservación
Conservamos los datos mientras tu cuenta exista y, después, el tiempo necesario para cumplir obligaciones legales, contables y de auditoría de los sorteos.

## 6. Tus derechos
Puedes ejercer tus derechos de acceso, rectificación, actualización, eliminación, oposición, portabilidad y suspensión del tratamiento escribiéndonos {contacto}. Responderemos en los plazos que establece la LOPDP. También puedes acudir a la Superintendencia de Protección de Datos Personales.

## 7. Seguridad
Usamos contraseñas cifradas con bcrypt, sesiones firmadas, control de acceso por rol, comprobantes privados y registros de auditoría. Ningún sistema es infalible: si detectamos un incidente que afecte tus datos, te informaremos según la ley.

## 8. Cookies
Usamos únicamente cookies necesarias para mantener tu sesión y preferencias (como el tema claro u oscuro). No usamos cookies de publicidad ni de rastreo de terceros.`,
  },
  reembolsos: {
    updatedAt: '2026-12-22T12:00:00-05:00',
    intro: 'Aquí explicamos en qué casos devolvemos el dinero y cómo recibirlo.',
    body: `## 1. Cuándo devolvemos el dinero
- El sorteo se canceló, por ejemplo por no alcanzar su meta mínima después de la postergación.
- Recibimos tu dinero, pero no pudimos aceptar el pago o emitir tus boletos.
- Pagaste dos veces por error el mismo pedido, o pagaste un monto mayor al indicado.

## 2. Cuándo no aplica
- Boletos ya emitidos en un sorteo que se realizó normalmente.
- Pagos rechazados por comprobantes falsos, alterados o de terceros sin autorización.
- Planes cuyo período ya está en curso, salvo error nuestro.

## 3. Cómo recibirlo
Si el sorteo se cancela, o si rechazamos un pago cuyo dinero sí recibimos, creamos la devolución sin que tengas que pedirla. Te avisaremos para que indiques la cuenta bancaria desde el detalle del pago, en «Mis boletos y pagos».
En los demás casos, escríbenos {contacto} indicando tu cédula, el sorteo o plan y la referencia del comprobante. La cuenta bancaria debe estar a nombre del titular de la cuenta en TuSuerte.

## 4. Plazos
Hacemos la transferencia después de que registres tu cuenta. Al completarla verás la referencia y el comprobante en el detalle del pago. Si no registras una cuenta, te lo recordaremos y la devolución seguirá pendiente: no caduca por sí sola.`,
  },
} as const;
