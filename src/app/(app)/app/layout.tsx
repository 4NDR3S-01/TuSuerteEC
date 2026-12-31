
import { formatDate } from '../../../lib/raffle/labels';
import type { ReactNode } from "react";
import { AppShell } from "../../../components/app/app-shell";
import { getCurrentUser } from "../../../lib/auth/get-user";
import { loadTodos } from "../../../lib/queries/participations";
import { showsBalance } from "../../../lib/queries/balance";
import { prisma } from "../../../lib/db";
import { checkAfterVisit } from "../../../worker/on-demand";

type DashboardLayoutProps = {
  children: ReactNode;
};

export default async function DashboardLayout({ children }: DashboardLayoutProps) {
  checkAfterVisit();
  const user = await getCurrentUser();
  
  // Son datos de apoyo: si fallan, la página pedida se muestra igual
  const [subscriptionInfo, todos, balance] = user
    ? await Promise.all([loadPlan(user.id).catch(logged(null)), loadTodos(user.id, new Date()).catch(logged([])), showsBalance(user.id).catch(logged(false))])
    : [null, [], false];

  return <AppShell subscription={subscriptionInfo} todos={todos} balance={balance}>{children}</AppShell>;
}

const logged = <T,>(fallback: T) => (error: unknown): T => {
  console.error('[app] datos del menú', error);
  return fallback;
};

async function loadPlan(userId: string) {
  const subscription = await prisma.subscriptions.findFirst({
    where: { status: 'active', user_id: userId, current_period_end: { gt: new Date() } },
    select: { current_period_end: true, plans: { select: { name: true } } },
    orderBy: { current_period_end: 'desc' },
  });
  if (!subscription?.plans || !subscription.current_period_end) return null;
  return { planName: subscription.plans.name, renewalDate: formatDate(subscription.current_period_end) };
}
