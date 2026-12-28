import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ResetPasswordForm } from "../../../components/auth/reset-password-form";
import { AuthPageLayout } from "../../../components/auth/auth-page-layout";
import { getCurrentUser } from "../../../lib/auth/get-user";
import { getRedirectPath } from "../../../lib/auth/roles";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Recuperar contraseña",
  robots: { index: false },
};

export default async function RecoverPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect(getRedirectPath(user.role));
  }

  return (
    <AuthPageLayout title="Recupera tu contraseña" description="Te enviaremos un enlace personal. Vence en 1 hora y solo funciona una vez.">
      <ResetPasswordForm />
      <div className="auth-links">
        <p>
          ¿La recordaste? <Link href="/iniciar-sesion">Volver a iniciar sesión</Link>
        </p>
      </div>
    </AuthPageLayout>
  );
}
