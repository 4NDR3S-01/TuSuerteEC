import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignOutButton } from "../../../components/auth/sign-out-button";
import { ContactLine } from "../../../components/legal/legal-page";
import { PurchaseSteps } from "../../../components/payments/purchase-steps";
import { RefundCard } from "../../../components/payments/refund-card";
import { PrizeClaim } from "../../../components/raffles/prize-claim";
import { Card, Notice } from "../../../components/ui/kit";
import { getAccountHolder } from "../../../lib/auth/get-user";
import { getRedirectPath } from "../../../lib/auth/roles";
import { suspensionReason } from "../../../lib/auth/suspension";
import { prisma } from "../../../lib/db";
import { formatDateTime, formatPrice, plural } from "../../../lib/format";
import { PURCHASE_SELECT, toPurchase } from "../../../lib/payments/purchase";
import { loadOpenPrizes } from "../../../lib/queries/participations";
import { balanceOf } from "../../../lib/balance/ledger";
import { WithdrawForm } from "../../../components/payments/balance-forms";
import { ownRefund } from "../../../lib/refunds/own";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Cuenta suspendida", robots: { index: false } };

/** Lo que conserva una cuenta suspendida: sus boletos, sus premios y sus devoluciones */
export default async function SuspendedAccountPage() {
  const user = await getAccountHolder();
  if (!user) redirect("/iniciar-sesion?redirectTo=%2Fcuenta-suspendida");
  if (!user.suspension) redirect(getRedirectPath(user.role));

  const mine = { user_id: user.id };
  const [prizes, refunds, entries, pending, unfinished, balanceCents] = await Promise.all([
    loadOpenPrizes(user.id, new Date()),
    prisma.refunds.findMany({ where: { ...mine, status: { in: ["requested", "ready"] } }, orderBy: { created_at: "asc" } }),
    prisma.raffle_entries.findMany({
      where: { ...mine, excluded_at: null, raffles: { status: { in: ["active", "verifying", "closed"] } } },
      orderBy: { ticket_number: "asc" },
      select: { ticket_number: true, raffles: { select: { id: true, title: true, draw_date: true } } },
    }),
    prisma.payment_transactions.findMany({
      where: { ...mine, status: "pending" },
      orderBy: { created_at: "asc" },
      select: { id: true, amount: true, currency: true, raffles: { select: { title: true } } },
    }),
    // También las vencidas hace poco: pudo transferir antes de la suspensión
    prisma.payment_transactions.findMany({
      where: { ...mine, status: { in: ["awaiting", "expired"] }, expires_at: { gt: new Date(Date.now() - 30 * 86_400_000) } },
      orderBy: { created_at: "asc" },
      select: PURCHASE_SELECT,
    }),
    balanceOf(prisma, user.id),
  ]);
  const raffles = Array.from(new Map(entries.map((entry) => [entry.raffles.id, entry.raffles])).values()).map((raffle) => ({
    ...raffle,
    tickets: entries.filter((entry) => entry.raffles.id === raffle.id).map((entry) => entry.ticket_number),
  }));

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-12 sm:px-6 sm:py-16">
      <header className="space-y-3">
        <h1 className="text-3xl font-extrabold sm:text-4xl">Tu cuenta está suspendida</h1>
        <p className="text-lg">{suspensionReason(user.suspension.code).message}</p>
        <p className="text-[color:var(--muted-foreground)]">
          Mientras tanto no puedes comprar ni cambiar tus datos. Conservas tus boletos y participas con ellos. Si crees que es un error, escríbenos <ContactLine />.
        </p>
      </header>

      {prizes.map((prize) => (
        <PrizeClaim key={prize.id} prize={prize} contact={{ phone: user.phoneNumber ?? null, email: user.email }} canEditContact={false} />
      ))}
      {refunds.map((refund) => (
        <RefundCard key={`${refund.id}:${refund.updated_at.toISOString()}`} refund={ownRefund(refund)} holderName={user.fullName} idPrefix={refund.id} />
      ))}

      {balanceCents > 0 && (
        <Card className="space-y-4 p-5 sm:p-6">
          <h2 className="text-lg font-bold">Tienes {formatPrice(balanceCents / 100)} de saldo</h2>
          {refunds.some((refund) => refund.transaction_id === null) ? <p className="text-sm">Podrás pedir otro retiro cuando transfiramos el anterior.</p> : <WithdrawForm balanceCents={balanceCents} holderName={user.fullName} />}
        </Card>
      )}

      <Card className="space-y-4 p-5 sm:p-6">
        <h2 className="text-lg font-bold">Tus boletos en juego</h2>
        {raffles.length === 0 ? <p className="text-sm text-[color:var(--muted-foreground)]">No tienes boletos en sorteos abiertos.</p> : (
          <ul className="divide-y divide-[color:var(--border)] text-sm">
            {raffles.map((raffle) => (
              <li key={raffle.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
                <p className="font-semibold [overflow-wrap:anywhere]">{raffle.title}</p>
                <p className="text-[color:var(--muted-foreground)]">{plural(raffle.tickets.length, "boleto")}{raffle.draw_date && ` · se sortea el ${formatDateTime(raffle.draw_date)}`}</p>
                <p className="font-mono [overflow-wrap:anywhere]">{raffle.tickets.map((number) => `#${number}`).join("  ")}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {unfinished.length > 0 && (
        <Card className="space-y-8 p-5 sm:p-6">
          <h2 className="text-lg font-bold">¿Ya habías transferido?</h2>
          {unfinished.map((row) => <PurchaseSteps key={row.id} purchase={toPurchase(row)} proofOnly />)}
        </Card>
      )}

      {pending.length > 0 && (
        <Notice tone="warning" title="Pagos en revisión">
          {pending.map((payment) => (
            <span key={payment.id} className="block">{formatPrice(payment.amount, payment.currency)} · {payment.raffles?.title ?? "Plan"}</span>
          ))}
          Te avisaremos por correo cuando los revisemos.
        </Notice>
      )}

      <SignOutButton />
    </div>
  );
}
