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
    default: "AK Bakery | Roti Segar, Kue, dan Snack Box Depok",
    template: "%s | AK Bakery",
  },
  description: siteConfig.description,
  keywords: [
    "AK Bakery",
    "Adiskirani Bakery",
    "roti segar Depok",
    "snack box Depok",
    "salt bread Depok",
    "sourdough Depok",
    "snack box kantor Jakarta",
    "bazar roti AK Bakery",
  ],
  authors: [{ name: siteConfig.name }],
  creator: siteConfig.name,
  publisher: siteConfig.name,
  alternates: { canonical: "/" },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "id_ID",
    url: "/",
    siteName: siteConfig.name,
    title: "AK Bakery | Roti Segar, Kue, dan Snack Box Depok",
    description: siteConfig.description,
    images: [
      {
        url: "/images/hero/double-choco.webp",
        width: 1200,
        height: 630,
        alt: "Roti Double Choco dan sajian panggang segar AK Bakery Depok",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "AK Bakery | Roti Segar, Kue, dan Snack Box Depok",
    description: siteConfig.description,
    images: ["/images/hero/double-choco.webp"],
  },
  formatDetection: {
    telephone: false,
    address: false,
    email: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#9a1d22",
  colorScheme: "light",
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
