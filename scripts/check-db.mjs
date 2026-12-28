// Se ejecuta antes de dev, start y worker: avisa si la base no está lista.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import nextEnv from '@next/env';
import { PrismaClient } from '@prisma/client';
import { pendingMigrations } from './pending-migrations.mjs';

nextEnv.loadEnvConfig(process.cwd());

const folders = readdirSync(join(process.cwd(), 'prisma', 'migrations'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const prisma = new PrismaClient({ log: [] });

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

try {
  let applied;
  try {
    applied = await prisma.$queryRaw`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations`;
  } catch (error) {
    // 42P01: la tabla no existe, así que nada se ha migrado.
    if (error?.meta?.code === '42P01' || /42P01/.test(String(error?.message))) {
      applied = [];
    } else {
      throw error;
    }
  }
  const pending = pendingMigrations(folders, applied);
  if (pending.length > 0) {
    fail(
      `Faltan ${pending.length} actualizaciones de la base de datos: ${pending.join(', ')}. ` +
        'Haz una copia de seguridad y ejecuta: npm run db:deploy',
    );
  }
} catch (error) {
  // No se imprime el error: puede incluir DATABASE_URL.
  // P1001 y P1002: el servidor no responde. Prisma no siempre expone el código, así que
  // también se reconoce su texto. Cualquier otra causa es de configuración.
  const unreachable =
    ['P1001', 'P1002'].includes(error?.errorCode) ||
    /Can't reach database server|Timed out/.test(String(error?.message));
  if (unreachable) {
    fail('No hay conexión con PostgreSQL. Inícialo con: sudo systemctl start postgresql');
  } else {
    fail('No se pudo consultar la base de datos. Revisa DATABASE_URL en el archivo .env.');
  }
} finally {
  await prisma.$disconnect();
}
