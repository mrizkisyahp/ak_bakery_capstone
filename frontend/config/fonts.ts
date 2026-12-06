import { Caveat, Cinzel, Lato } from "next/font/google";

export const fontDisplay = Cinzel({
  subsets: ["latin"],
  weight: ["600"],
  variable: "--font-display-face",
});

export const fontScript = Caveat({
  subsets: ["latin"],
  weight: ["600"],
  variable: "--font-script-face",
});

export const fontBody = Lato({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-body-face",
});
