import type { ReactNode } from "react";

import "./site.css";

import { AnnouncementBar } from "../../components/home/announcement-bar";
import { SiteFooter } from "../../components/layout/site-footer";
import { SiteHeader } from "../../components/layout/site-header";
import { MotionRoot } from "../../components/motion/motion-root";
import { PLANS_HREF, PUBLIC_NAV_ITEMS } from "../../config/navigation";
import { PreviewBar } from "../../components/site/preview-bar";
import { loadAnnouncement, loadHasPlans } from "../../lib/queries/site";
import { isPreviewing, loadTexts } from "../../lib/site/store";
import { checkAfterVisit } from "../../worker/on-demand";

// La barra de anuncios y las páginas públicas leen la base de datos en cada visita. Si no responde, la página sale igual.
export const dynamic = "force-dynamic";

/** Sin planes, o con esa sección oculta, el menú no debe llevar a ella */
async function showsPlans() {
  const [hasPlans, home] = await Promise.all([loadHasPlans(), loadTexts("inicio")]);
  return hasPlans && !home.sections.some((section) => section.id === "plans" && section.hidden);
}

type PublicLayoutProps = {
  children: ReactNode;
};

export default async function PublicLayout({ children }: PublicLayoutProps) {
  checkAfterVisit();
  const [announcement, hasPlans] = await Promise.all([loadAnnouncement(), showsPlans()]);
  const previewing = await isPreviewing();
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
      {previewing && <PreviewBar />}
    </div>
  );
}
