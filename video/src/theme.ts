import {loadFont as loadInter} from "@remotion/google-fonts/Inter";
import {loadFont as loadNunito} from "@remotion/google-fonts/Nunito";

export const CREAM = "#F7F3EE";
export const INK = "#1F2430";
export const BLUE = "#0866FF";
export const PINK = "#FFC7D6";
export const MINT = "#B8E6CF";
export const PEACH = "#FFD9B0";
export const LILAC = "#D9CBFF";
export const SKY = "#B8D8FF";

export const inter = loadInter("normal", {weights: ["400", "700", "800"], subsets: ["latin"]});
export const nunito = loadNunito("normal", {weights: ["800", "900"], subsets: ["latin"]});

export const HEADLINE = "Nunito, 'Inter', sans-serif";
export const BODY = "Inter, sans-serif";

export function pastel(i: number): string {
  return [PINK, MINT, PEACH, LILAC, SKY][i % 5];
}
