import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { RegisterForm } from "../../../components/auth/register-form";
import { AuthPageLayout } from "../../../components/auth/auth-page-layout";
import { getCurrentUser } from "../../../lib/auth/get-user";
import { getRedirectPath, safeInternalPath } from "../../../lib/auth/roles";
import { prisma } from "../../../lib/db";
import { getReferralSettings } from "../../../lib/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Crear cuenta",
  description: "Regístrate gratis en TuSuerte para participar en sorteos con reglas claras y resultados verificables.",
};

type RegisterPageProps = {
  searchParams?: Promise<{ ref?: string; redirectTo?: string }>;
};

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const user = await getCurrentUser();
  if (user) {
    redirect(getRedirectPath(user.role));
  }

  const params = await searchParams;
  const candidate = params?.ref ?? (await cookies()).get("ref")?.value;
  const referralCode = typeof candidate === "string" && /^[A-Za-z0-9]{4,12}$/.test(candidate) ? candidate.toUpperCase() : null;

  // Solo se anuncia un descuento que sí se va a entregar
  const known = referralCode !== null && (await prisma.profiles.count({ where: { referral_code: referralCode, user: { suspended_at: null } } })) > 0;
  const program = known ? await getReferralSettings() : null;
  const friendPercent = program?.enabled ? program.friendPercent : 0;

  return (
    <AuthPageLayout title="Crea tu cuenta" description="Registrarte no tiene costo.">
      <RegisterForm referralCode={referralCode} friendPercent={friendPercent} redirectTo={safeInternalPath(params?.redirectTo)} />
    </AuthPageLayout>
  );
}
