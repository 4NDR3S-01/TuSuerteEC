import { prisma } from '../db';
import { formatDate, formatDateTime } from '../format';
import { forEachIsolated } from '../isolate';
import { notify } from '../notify';
import { enrollPendingSubscribers } from '../raffle/entries';

const DAY_MS = 86_400_000;
/** Un plan vencido hace más tiempo se marca sin avisar: el aviso ya no le sirve a nadie */
const STALE_NOTICE_DAYS = 60;

/** Pone en marcha los planes comprados para después del anterior */
async function startScheduled(now: Date): Promise<void> {
  const due = await prisma.subscriptions.findMany({
    where: { status: 'scheduled', current_period_start: { lte: now }, current_period_end: { gt: now } },
    select: { id: true, user_id: true, current_period_end: true, plans: { select: { name: true } } },
  });
  await forEachIsolated(due, (subscription) =>
    prisma.$transaction(async (tx) => {
      const started = await tx.subscriptions.updateMany({ where: { id: subscription.id, status: 'scheduled' }, data: { status: 'active' } });
      if (started.count === 0) return;
      await notify(tx, {
        userId: subscription.user_id,
        type: 'success',
        title: 'Empezó tu nuevo plan',
        message: `Tu plan ${subscription.plans?.name ?? 'nuevo'} ya está activo, hasta el ${formatDate(subscription.current_period_end)}.`,
        actionUrl: '/app/planes',
        email: 'subscription',
        dedupeKey: `plan-started:${subscription.id}`,
      });
    }),
  );
}

/** Avisa de los vencimientos, marca los planes terminados e inscribe a quien tiene cupo libre */
export async function processSubscriptions(now: Date): Promise<void> {
  const ending = await prisma.subscriptions.findMany({
    where: { status: { in: ['active', 'scheduled'] }, current_period_end: { lte: new Date(now.getTime() + 7 * DAY_MS) } },
    select: { id: true, user_id: true, current_period_end: true, plans: { select: { name: true } }, profiles: { select: { user: { select: { suspended_at: true } } } } },
  });
  const renewing = new Set(
    (
      await prisma.payment_transactions.findMany({
        where: { user_id: { in: ending.map((row) => row.user_id) }, transaction_type: 'subscription', status: 'pending' },
        select: { user_id: true },
      })
    ).map((row) => row.user_id),
  );
  // Ya pagaron el siguiente: ni falta renovar ni se quedan sin plan
  const continuing = new Set(
    (await prisma.subscriptions.findMany({ where: { user_id: { in: ending.map((row) => row.user_id) }, status: 'scheduled', current_period_end: { gt: now } }, select: { user_id: true } })).map((row) => row.user_id),
  );

  const notices = forEachIsolated(ending, async (subscription) => {
    const end = subscription.current_period_end!;
    const left = end.getTime() - now.getTime();
    const plan = subscription.plans?.name ?? 'actual';
    const inReview = renewing.has(subscription.user_id);
    const suspended = Boolean(subscription.profiles.user.suspended_at);
    // La fecha forma parte de la clave: al renovar, los avisos empiezan de nuevo
    const notice = (stage: string) => ({
      userId: subscription.user_id,
      actionUrl: '/app/planes',
      email: 'subscription' as const,
      dedupeKey: `plan-${stage}:${subscription.id}:${end.toISOString()}`,
    });

    if (left > 0) {
      if (inReview || suspended || continuing.has(subscription.user_id)) return;
      const lastDay = left <= DAY_MS;
      await prisma.$transaction((tx) =>
        notify(tx, {
          ...notice(lastDay ? '1d' : '7d'),
          expiresAt: end,
          title: lastDay ? 'Tu plan termina mañana' : 'Tu plan termina pronto',
          message: `Tu plan ${plan} termina el ${formatDateTime(end)}. Si quieres seguir participando automáticamente, renuévalo antes: el nuevo período empieza al terminar el actual.`,
        }),
      );
      return;
    }

    await prisma.$transaction(async (tx) => {
      // Condicionado: una renovación aprobada en este momento prevalece
      const expired = await tx.subscriptions.updateMany({
        where: { id: subscription.id, status: { in: ['active', 'scheduled'] }, current_period_end: { lte: now } },
        data: { status: 'expired' },
      });
      if (expired.count === 0 || suspended || continuing.has(subscription.user_id) || left < -STALE_NOTICE_DAYS * DAY_MS) return;
      await notify(tx, {
        ...notice('expired'),
        type: 'warning',
        title: 'Tu plan terminó',
        message: `Tu plan ${plan} terminó el ${formatDate(end)}. Conservas tus participaciones actuales. ${inReview ? 'Tu pago está en revisión: activaremos el plan cuando lo verifiquemos.' : 'Renueva para entrar a los próximos sorteos.'}`,
      });
    });
  });

  // Un aviso que falla no deja sin inscribir a los demás; el error se informa al final
  const failed = await notices.then(() => startScheduled(now)).then(() => null, (error: Error) => error);
  await enrollPendingSubscribers(now);
  if (failed) throw failed;
}
