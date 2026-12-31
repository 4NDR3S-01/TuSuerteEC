import type { Metadata } from "next";
import { LegalDocument } from "../../../components/legal/legal-document";
import type { SearchParams } from "../../../lib/queries/page";

export const metadata: Metadata = { title: "Política de reembolsos", alternates: { canonical: "/reembolsos" } };

/** El texto se edita en Administración › Sitio web; el de fábrica está en `config/legal.ts` */
export default function RefundsPage({ searchParams }: { searchParams?: SearchParams }) {
  return <LegalDocument id="reembolsos" title="Política de reembolsos" searchParams={searchParams} />;
}
