import type { Metadata } from "next";
import { Suspense } from "react";
import { UpdatePasswordForm } from "../../../components/auth/update-password-form";
import { AuthPageLayout } from "../../../components/auth/auth-page-layout";

export const metadata: Metadata = {
  title: "Nueva contraseña",
  robots: { index: false },
};

export default function UpdatePasswordPage() {
  return (
    <AuthPageLayout title="Crea una contraseña nueva" description="Al guardarla se cerrarán, por seguridad, todas tus sesiones abiertas.">
      <Suspense fallback={null}>
        <UpdatePasswordForm />
      </Suspense>
    </AuthPageLayout>
  );
}
