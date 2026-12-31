import type { Metadata, Viewport } from "next";
import { Archivo, Geist_Mono } from "next/font/google";

import { ThemeProvider } from "../components/theme/theme-provider";
import { AuthProvider } from "../components/auth/auth-provider";
import { ToastProvider } from "../components/ui/toast-provider";
import { SITE } from "../config/site";
import "./globals.css";

// Una sola familia en todo el sistema: extendida en títulos, condensada en números de boleto
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  // Solo la usan los códigos: el sitio público no la descarga al abrir
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: "TuSuerte: sorteos en línea que puedes comprobar",
    template: "%s | TuSuerte",
  },
  description: SITE.description,
  applicationName: SITE.name,
  icons: {
    icon: "/favicon.ico",
  },
  openGraph: {
    type: "website",
    locale: "es_EC",
    siteName: SITE.name,
    title: "TuSuerte: sorteos en línea que puedes comprobar",
    description: SITE.description,
  },
  twitter: {
    card: "summary_large_image",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7fb" },
    { media: "(prefers-color-scheme: dark)", color: "#070b17" },
  ],
};

// Aplica el tema guardado antes de pintar la página (evita el parpadeo claro/oscuro).
// También marca la página con `data-still` hasta el primer desplazamiento: lo que está más abajo espera para descargarse.
// Y con `data-failed` si los archivos de JavaScript no llegan: la película de la portada se muestra entonces como escenas fijas.
const themeScript = `
  (function () {
    var page = document.documentElement;
    page.dataset.still = '';
    window.addEventListener('scroll', function () { delete page.dataset.still; }, { once: true, passive: true });
    var fail = function () { if (!document.querySelector('.site[data-ready]')) page.dataset.failed = ''; };
    window.addEventListener('error', function (event) { if (event.target && event.target.tagName === 'SCRIPT') fail(); }, true);
    window.addEventListener('load', function () { if (!window.next) fail(); });
    try {
      var stored = window.localStorage.getItem('theme-preference');
      var mode = stored === 'light' || stored === 'dark'
        ? stored
        : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      var root = document.documentElement;
      root.dataset.theme = mode;
      root.dataset.themeMode = mode;
      root.style.setProperty('color-scheme', mode);
    } catch (error) {}
  })();
`.trim();

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-EC" data-theme="light" data-theme-mode="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body
        className={`app-shell ${archivo.variable} ${geistMono.variable} antialiased`}
        suppressHydrationWarning
      >
        <a href="#contenido" className="skip-link">
          Saltar al contenido
        </a>
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>{children}</AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
