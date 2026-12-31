import type { Metadata } from "next";
import { LegalDocument } from "../../../components/legal/legal-document";
import type { SearchParams } from "../../../lib/queries/page";

export const metadata: Metadata = { title: "Bases generales de los sorteos", alternates: { canonical: "/bases" } };

/** El texto se edita en Administración › Sitio web; el de fábrica está en `config/legal.ts` */
export default function RulesPage({ searchParams }: { searchParams?: SearchParams }) {
  return <LegalDocument id="bases" title="Bases generales de los sorteos" searchParams={searchParams} />;
}
