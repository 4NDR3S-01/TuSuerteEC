// Prepara la base al publicar en Vercel (ver «vercel-build» en package.json). Solo en producción: las vistas previas no la tocan.
// Con SEED_ON_DEPLOY=true carga los datos iniciales, y para eso exige una contraseña de administrador propia.
import { execFileSync } from 'node:child_process';

const { DATABASE_URL, DATABASE_URL_UNPOOLED, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_ON_DEPLOY, VERCEL_ENV } = process.env;

if (VERCEL_ENV !== 'production') {
  console.log('Base de datos: sin cambios (no es producción).');
} else if (!DATABASE_URL) {
  console.warn('Falta DATABASE_URL: el sitio se publica, pero las páginas que usan la base mostrarán un error.');
} else {
  // Las migraciones necesitan la conexión directa: las compartidas (pooler) no guardan el bloqueo entre consultas
  const env = { ...process.env, DATABASE_URL: DATABASE_URL_UNPOOLED || DATABASE_URL };
  const run = (...args) => execFileSync('npx', args, { env, stdio: 'inherit' });
  run('prisma', 'migrate', 'deploy');
  if (SEED_ON_DEPLOY === 'true') {
    if (!SEED_ADMIN_EMAIL || (SEED_ADMIN_PASSWORD ?? '').length < 12) {
      console.error('Para cargar los datos iniciales define SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD (12 caracteres o más).');
      process.exit(1);
    }
    run('prisma', 'db', 'seed');
  }
}
