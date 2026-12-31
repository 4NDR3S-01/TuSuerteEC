import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CheckCircle2 } from "lucide-react";

import { LoginForm } from "../../../components/auth/login-form";
import { AuthPageLayout } from "../../../components/auth/auth-page-layout";
import { SessionExpiredMessage } from "../../../components/auth/session-expired-message";
import { Notice } from "../../../components/ui/kit";
import { getAccountHolder } from "../../../lib/auth/get-user";
import { getRedirectPath, safeInternalPath } from "../../../lib/auth/roles";
import { SUSPENDED_PATH } from "../../../lib/auth/suspension";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Iniciar sesión",
  robots: { index: false },
};

type LoginPageProps = {
  searchParams?: Promise<{ redirectTo?: string; reason?: string }>;
};

// Solo se muestran mensajes conocidos (nunca texto arbitrario de la URL)
const REASONS: Record<string, string> = {
  password_changed: "Cambiaste tu contraseña. Inicia sesión con la nueva.",
  password_reset: "Tu contraseña se restableció. Ya puedes iniciar sesión.",
  registered: "Tu cuenta está lista. Inicia sesión para continuar.",
  email_changed: "Actualizaste tu correo. Inicia sesión con la nueva dirección.",
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const user = await getAccountHolder();
  if (user) {
    redirect(user.suspension ? SUSPENDED_PATH : getRedirectPath(user.role));
  }

  const params = await searchParams;
  const redirectTo = safeInternalPath(params?.redirectTo);
  const reason = params?.reason ? REASONS[params.reason] : undefined;

  return (
    <AuthPageLayout title="Inicia sesión" description="Usa el correo y la contraseña con los que te registraste.">
      <Suspense fallback={null}>
        <SessionExpiredMessage />
      </Suspense>
      {reason && (
        <Notice tone="success" icon={CheckCircle2}>
          {reason}
        </Notice>
      )}
      <LoginForm redirectTo={redirectTo} />
      <div className="auth-links">
        <Link href="/recuperar">¿Olvidaste tu contraseña?</Link>
        <p>
          ¿No tienes cuenta?{" "}
          <Link href={redirectTo ? `/registro?redirectTo=${encodeURIComponent(redirectTo)}` : "/registro"}>Regístrate</Link>
        </p>
      </div>
    </AuthPageLayout>
  );
}
