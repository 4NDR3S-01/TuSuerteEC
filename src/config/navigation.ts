/** Sección de la portada: solo existe si hay planes activos */
export const PLANS_HREF = "/#planes";

export const PUBLIC_NAV_ITEMS = [
  { href: "/sorteos", label: "Sorteos" },
  { href: "/resultados", label: "Resultados" },
  { href: "/#como-funciona", label: "Cómo funciona" },
  { href: PLANS_HREF, label: "Planes" },
  { href: "/ayuda", label: "Ayuda" },
] as const;

export type PublicNavItem = (typeof PUBLIC_NAV_ITEMS)[number];

export const LEGAL_NAV_ITEMS = [
  { href: "/terminos", label: "Términos y condiciones" },
  { href: "/bases", label: "Bases generales de los sorteos" },
  { href: "/privacidad", label: "Política de privacidad" },
  { href: "/reembolsos", label: "Política de reembolsos" },
] as const;
