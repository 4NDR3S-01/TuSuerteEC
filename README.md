# TuSuerte

Plataforma de sorteos en línea para Ecuador hecha con Next.js 15, PostgreSQL (Prisma) y Auth.js.
Los pagos son manuales (transferencia o código QR): el participante sube su comprobante y el equipo lo verifica.
Un proceso automático cierra, posterga, cancela y realiza los sorteos a su hora. Los ganadores se eligen con un algoritmo publicado y verificable desde el navegador.

## Requisitos

- Node.js 20 o superior
- PostgreSQL 15 o superior

## Puesta en marcha local

1. **Crear la base de datos** (una sola vez):

   ```bash
   sudo systemctl start postgresql
   sudo -u postgres psql -c "CREATE USER tusuerte WITH PASSWORD 'tusuerte' CREATEDB;"
   sudo -u postgres psql -c "CREATE DATABASE tusuerte OWNER tusuerte;"
   ```

2. **Variables de entorno:** copia `.env.example` a `.env` y completa al menos `AUTH_SECRET` y
   `DATA_ENCRYPTION_KEY` (genera cada una con `openssl rand -base64 32`). Los datos de contacto y del organizador son opcionales: lo que esté vacío no se muestra.

3. **Instalar, migrar y cargar datos iniciales:**

   ```bash
   npm install
   npm run db:migrate      # en producción: npm run db:deploy
   npm run db:seed
   ```

   El seed crea ciudades y parroquias de Ecuador, planes, sorteos y un método de pago de ejemplo, y el administrador
   `admin@tusuerte.local` / `Admin12345` (cámbialo con `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD`, y cambia la contraseña al entrar).

4. **Levantar el servidor:** `npm run dev` y abre <http://localhost:3000>.

5. **Levantar el proceso automático**, en otra terminal: `npm run worker`. Sin él, ningún sorteo cierra ni se realiza y no salen correos;
   el panel de administración avisa si está detenido.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` / `npm start` | Build y servidor de producción |
| `npm run worker` | Proceso automático: sorteos, premios, devoluciones, planes y correo |
| `npm run typecheck` | Verificación de tipos |
| `npm run lint` | ESLint (configuración oficial de Next) |
| `npm test` | Pruebas unitarias y de integración (Vitest) |
| `npm run db:test:prepare` | Aplica las migraciones a la base de pruebas |
| `npm run db:migrate` / `npm run db:deploy` | Migraciones (desarrollo / producción) |
| `npm run db:seed` | Datos iniciales (se puede repetir) |
| `npm run db:studio` | Prisma Studio |

## Roles y permisos

La matriz vive en `src/lib/auth/roles.ts` y el servidor la verifica en **cada** página y acción (el middleware es solo una primera barrera).

| Permiso | Participante | Staff | Admin |
| --- | :-: | :-: | :-: |
| Participar, ver sus boletos, pagos y comprobantes | ✓ | ✓ | ✓ |
| Revisar pagos (aprobar/rechazar; nunca los propios) | | ✓ | ✓ |
| Gestionar ganadores (contacto, entrega, foto, testimonio) | | ✓ | ✓ |
| Gestionar eventos en vivo | | ✓ | ✓ |
| Consultar todos los sorteos | | ✓ | ✓ |
| Crear, editar, publicar, pausar y cancelar sorteos | | | ✓ |
| Ejecutar un sorteo atrasado y descalificar ganadores | | | ✓ |
| Devoluciones y configuración | | | ✓ |
| Planes, métodos de pago, descuentos y referidos | | | ✓ |
| Usuarios (roles, suspensión), reportes y auditoría | | | ✓ |

Cambiar el rol, suspender una cuenta o cambiar la contraseña invalida las sesiones abiertas de esa cuenta.

**Cuentas del equipo:** en *Administración → Usuarios → Nueva cuenta del equipo* el admin crea cuentas de staff o de
administrador. Se genera una contraseña temporal que se muestra una sola vez; la persona ve un aviso hasta que la cambia en
*Mi cuenta*. Los participantes se registran solos en `/registro`.

## Integridad de los sorteos

- **Estados:** Borrador → Abierto → En revisión → Cerrado → Sorteado → Finalizado, o Cancelado. Una persona publica; desde ahí avanza el proceso automático.
- **Condiciones protegidas:** con participantes o pagos no se puede cambiar el premio, el precio ni la modalidad, reducir ganadores o límites, ni adelantar fechas.
- **Meta:** `min_tickets` cuenta boletos pagados y aprobados. Si no se alcanza, el sorteo se posterga una vez; si vuelve a fallar, se cancela y se crean las devoluciones. El público solo ve el porcentaje.
- **Cierre:** al terminar la revisión de pagos, fija la lista de boletos y publica `SHA-256(semilla)` (compromiso) y la huella de la lista. La semilla se guarda aparte (`raffle_draw_secrets`).
- **Ejecución:** a la hora del sorteo (al menos una hora después del cierre), revela la semilla y calcula los ganadores con `sha256-v2` (`src/lib/raffle/draw-algorithm.ts`, sin sesgo de módulo). Si la lista de boletos cambió desde el cierre, el sorteo se detiene y queda registrado. Si el proceso lleva 10 minutos de atraso, un administrador puede iniciarla.
- **Suplentes:** si el ganador no acepta a tiempo, renuncia o es descalificado, sigue el próximo boleto del mismo cálculo, sin contar los de quien ya perdió ese puesto. Los boletos saltados se publican y el verificador los comprueba. Los sorteos publicados con `sha256-v1` conservan su regla: `raffles.draw_algorithm` se fija al publicar.
- **Límite conocido:** el público puede comprobar que la semilla no cambió después de publicar su compromiso, pero no cómo se eligió antes. No afirmes que manipular es imposible.
- **Verificación:** `/resultados/[id]` repite el cálculo en el navegador del visitante.
- Boletos, aprobaciones y ejecuciones usan transacciones y bloqueos de fila: no hay números duplicados, dobles aprobaciones ni sorteos ejecutados dos veces.

## Pagos

1. El participante elige cantidad (y un código de descuento opcional); el **servidor** calcula el total.
2. Ve los datos de pago con el monto exacto, paga y sube el comprobante (se valida su tipo real por la firma del archivo).
3. Staff o admin lo revisan. Un mismo número de comprobante no puede usarse dos veces por método.
4. El sistema nunca aprueba ni rechaza pagos: si quedan pagos por revisar, el sorteo espera y alerta al equipo.
5. Al aprobar se emiten los boletos (o se activa/renueva el plan) y se avisa al participante; al rechazar se libera el código de descuento. Si el dinero sí llegó, se crea una devolución.

**Devoluciones:** el participante indica su cuenta (cifrada con `DATA_ENCRYPTION_KEY`) y el admin transfiere desde su banco y registra la referencia y el comprobante en *Administración → Devoluciones*.

Los comprobantes son privados: solo los ven su dueño y quien revisa pagos.

## Proceso automático

`npm run worker` revisa cada minuto (y justo a la hora de cada sorteo) y retoma lo pendiente si estuvo apagado:

- cierra la venta, espera la revisión de pagos, evalúa la meta, cierra y realiza los sorteos;
- recuerda los plazos de los premios y pasa al suplente. Nadie pierde un premio sin un último aviso con 24 horas ni sin constancia de que algún aviso le llegó (correo enviado, aviso leído o contacto registrado): mientras falte, el plazo se amplía y el equipo recibe una alerta;
- recuerda las cuentas bancarias que faltan para devolver dinero;
- avisa de planes por vencer, los vence e inscribe a los suscriptores con cupo libre;
- envía los correos pendientes, reintenta los fallidos y descarta los que ya no sirven.

Puede haber más de uno encendido: un bloqueo en la base impide que trabajen a la vez. Los plazos se cambian en
*Administración → Configuración* y cada sorteo conserva los que tenía al publicarse. El código está en `src/worker/`.

## Marketing

- Página pública por sorteo con enlaces para compartir; sorteos guardados con aviso 24 h antes del cierre.
- Códigos de descuento (porcentaje o monto, vigencia, límite total y por persona, alcance).
- Referidos: el código de invitación se recuerda 30 días; cuando se aprueba el primer pago del invitado, quien invitó recibe un código personal de un solo uso (porcentaje y vigencia configurables en *Administración → Descuentos y referidos*).

## Pruebas

```bash
# Unitarias + integración (usa la base tusuerte_test, nunca la de desarrollo)
psql "postgresql://tusuerte:tusuerte@localhost:5432/tusuerte" -c "CREATE DATABASE tusuerte_test"   # una vez
npm run db:test:prepare
npm test

# Extremo a extremo contra un servidor de producción apuntando a la base de pruebas
DATABASE_URL=$TEST_DATABASE_URL npx tsx prisma/seed.ts
DATABASE_URL=$TEST_DATABASE_URL npx tsx tests/e2e/create-users.ts
npm run build
DATABASE_URL=$TEST_DATABASE_URL NEXT_PUBLIC_APP_URL=http://localhost:3100 npx next start -p 3100 &
BASE_URL=http://localhost:3100 node tests/e2e/permissions.mjs   # matriz de permisos por HTTP
BASE_URL=http://localhost:3100 node tests/e2e/panels.mjs        # crear un sorteo, resolver pendientes, pausar y teclado
BASE_URL=http://localhost:3100 node tests/e2e/flow.mjs          # registro, compra y aprobación en Chromium
DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 npx tsx tests/e2e/auth.ts   # ingreso, registro en tres pasos y teclado
DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 npx tsx tests/e2e/home.ts   # la portada en todas sus situaciones, con su peso y velocidad (con el equipo desocupado)
DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 npx tsx tests/e2e/raffles.ts   # lista, filtros, detalle, galería y barra de compra
DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 npx tsx tests/e2e/pages.ts   # ayuda, nosotros, legales, impresión y errores (SIN_BASE=1 con la base caída)
BASE_URL=http://localhost:3100 node tests/e2e/motion.mjs        # movimiento del sitio público: sin JavaScript, reducido, navegación y giro
# Resultados y sorteo en vivo: ganadores, suplentes, estados y cortes de conexión. Vacía los sorteos de la base de pruebas.
DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node --conditions=react-server --import tsx tests/e2e/results.ts
# Sorteo automático de principio a fin y sorteo cancelado con devolución. Inicia el proceso automático por su cuenta,
# necesita DATABASE_URL y DATA_ENCRYPTION_KEY iguales a los del servidor, y muestra al final los IDs para la revisión visual.
DATABASE_URL=$TEST_DATABASE_URL BASE_URL=http://localhost:3100 node tests/e2e/automation.mjs
# Revisión visual: todas las páginas por rol, en tema claro y oscuro, móvil (390 px) y escritorio;
# falla si hay desplazamiento horizontal o errores de JavaScript. Necesita los IDs que muestra automation.mjs.
BASE_URL=http://localhost:3100 SCREENSHOTS_DIR=/tmp/capturas RAFFLE_ID=… DRAWN_RAFFLE_ID=… CANCELED_RAFFLE_ID=… LIVE_RAFFLE_ID=… PAYMENT_ID=… PERSON_ID=… node tests/e2e/visual-review.mjs
```

`npm test` vacía la base `tusuerte_test`: vuelve a cargar el seed y `tests/e2e/create-users.ts` antes de las pruebas de extremo a extremo.

## Producción

- Sirve el sitio por **HTTPS** y define `NEXT_PUBLIC_APP_URL=https://…` (activa HSTS).
- `AUTH_SECRET` único y secreto; nunca subas `.env` al repositorio.
- Guarda una copia de `DATA_ENCRYPTION_KEY` fuera del servidor: sin ella no se pueden leer las cuentas de las devoluciones.
- Configura SMTP para enviar los avisos y la recuperación de contraseña. Pruébalo en *Administración → Configuración*.
- Deja siempre encendido el proceso automático. `deploy/tusuerte-worker.service` es un ejemplo para `systemd`: ajusta el usuario y la carpeta, cópialo a `/etc/systemd/system/` y ejecuta `sudo systemctl enable --now tusuerte-worker`.
- **Antes de encenderlo por primera vez sobre una base con sorteos anteriores**, revisa los publicados cuya fecha de cierre ya pasó: el proceso los cerrará y sorteará cerca de una hora después, o los volverá a abrir una vez si no tienen boletos. Cancela o actualiza los que no deban seguir.
- En Vercel no se usa `npm run worker`: el mismo ciclo corre cada 30 minutos (`vercel.json` → `/api/proceso`) y con las visitas (`src/worker/on-demand.ts`; `WORKER_MODE=visits` o `process` lo fija a mano).
- En Vercel, que no tiene disco propio, los archivos subidos se guardan en la base (`src/lib/file-store.ts`; `FILE_STORAGE=disk` o `database` lo fija a mano).
- Respalda la base de datos y la carpeta `uploads/` (comprobantes e imágenes); si usas varias instancias, mueve `uploads/` a un almacenamiento compartido y el limitador de solicitudes (`src/lib/security/rate-limit.ts`) a Redis.
- Ejecuta `npm run db:deploy` en cada despliegue. `npm run dev`, `npm start` y `npm run worker` se detienen con un aviso si faltan migraciones.
- Revisa con un abogado los permisos que exige Ecuador para estos sorteos y los textos de `/terminos`, `/bases`, `/privacidad` y `/reembolsos` y luego define `NEXT_PUBLIC_LEGAL_REVIEWED=true`.

## Estructura

- `prisma/` — esquema, migraciones y seed
- `src/auth.ts`, `src/auth.config.ts`, `src/middleware.ts` — autenticación y primera barrera de rutas
- `src/lib/auth/` — sesión, matriz de permisos y guardas
- `src/lib/actions/` — acciones de servidor (auth, perfil, admin, marketing, notificaciones)
- `src/lib/payments/` — solicitudes, precios y revisión de pagos
- `src/lib/raffle/` — boletos, ciclo de vida y algoritmo verificable
- `src/worker/` — proceso automático
- `src/lib/refunds/`, `src/lib/subscriptions/` — devoluciones y vencimiento de planes
- `src/lib/marketing/` — descuentos, referidos y favoritos
- `src/lib/audit.ts` — registro de auditoría
- `src/components/ui/kit.tsx` — componentes base del sistema de diseño
- `tests/` — pruebas unitarias, de integración y de extremo a extremo
