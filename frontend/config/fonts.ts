import { Caveat, Cinzel, Lato } from "next/font/google";

export const fontDisplay = Cinzel({
  subsets: ["latin"],
  weight: ["600"],
  display: "swap",
  preload: true,
  variable: "--font-display-face",
});

export const fontScript = Caveat({
  subsets: ["latin"],
  weight: ["600"],
  display: "swap",
  preload: false,
  variable: "--font-script-face",
});

export const fontBody = Lato({
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
  preload: true,
  variable: "--font-body-face",
});
