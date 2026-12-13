import type { Metadata, Viewport } from "next";
import { Suspense, type ReactNode } from "react";
import { RouteProgressBar } from "@/components/shared/route-progress-bar";
import { SplashScreen } from "@/components/shared/splash-screen";
import { fontBody, fontDisplay, fontScript } from "@/config/fonts";
import { siteConfig } from "@/config/site";
import { env } from "@/lib/env";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(env.siteUrl),
  title: {
    default: "AK Bakery | Roti, Kue, dan Snack Box dari Depok",
    template: "%s | AK Bakery",
  },
  description: siteConfig.description,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "id_ID",
    siteName: siteConfig.name,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#9a1d22",
};

const fontVariables = [fontDisplay, fontScript, fontBody]
  .map((font) => font.variable)
  .join(" ");

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id" className={fontVariables}>
      <body className="bg-surface type-body text-ink">
        <Suspense fallback={null}>
          <RouteProgressBar />
        </Suspense>
        <SplashScreen />
        {children}
      </body>
    </html>
  );
}
