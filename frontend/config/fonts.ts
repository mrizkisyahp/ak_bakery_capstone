import { Bodoni_Moda, Caveat, Cinzel, Lato } from "next/font/google";

export const fontDisplay = Cinzel({ subsets: ["latin"], weight: ["600"], variable: "--font-display-face" });
export const fontHeading = Bodoni_Moda({ subsets: ["latin"], axes: ["opsz"], variable: "--font-heading-face" });
export const fontScript = Caveat({ subsets: ["latin"], weight: ["600"], variable: "--font-script-face" });
export const fontBody = Lato({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-body-face" });