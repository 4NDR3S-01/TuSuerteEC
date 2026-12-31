import type { ReactNode } from "react";

import "./site.css";

import { AnnouncementBar } from "../../components/home/announcement-bar";
import { SiteFooter } from "../../components/layout/site-footer";
import { SiteHeader } from "../../components/layout/site-header";
import { MotionRoot } from "../../components/motion/motion-root";
import { PLANS_HREF, PUBLIC_NAV_ITEMS } from "../../config/navigation";
import { loadAnnouncement, loadHasPlans } from "../../lib/queries/site";

// La barra de anuncios y las páginas públicas leen la base de datos en cada visita. Si no responde, la página sale igual.
export const dynamic = "force-dynamic";

type PublicLayoutProps = {
  children: ReactNode;
};

export default async function PublicLayout({ children }: PublicLayoutProps) {
  const [announcement, hasPlans] = await Promise.all([loadAnnouncement(), loadHasPlans()]);
  const navItems = hasPlans ? PUBLIC_NAV_ITEMS : PUBLIC_NAV_ITEMS.filter((item) => item.href !== PLANS_HREF);

  return (
    <div className="site flex min-h-screen flex-col bg-[color:var(--background)] text-[color:var(--foreground)]">
      <AnnouncementBar event={announcement} />
      <SiteHeader navItems={navItems} />
      <MotionRoot />
      <main id="contenido" className="flex-1">
        {children}
      </main>
      <SiteFooter hasPlans={hasPlans} />
    </div>
  );
}
