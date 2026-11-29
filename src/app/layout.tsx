import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, DM_Sans } from "next/font/google";
import "./globals.css";

const display = Cormorant_Garamond({ subsets: ["latin"], weight: ["400", "500", "600"], style: ["normal", "italic"], variable: "--font-display", display: "swap" });
const sans = DM_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: "Continental Barbearia | O seu lugar, o seu estilo",
  description: "Barbearia Continental. Técnica, tradição e cuidado em cada detalhe. Reserve seu horário.",
  openGraph: { title: "Continental Barbearia", description: "Um ritual à altura do seu estilo.", locale: "pt_BR", type: "website" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#11100f" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR" className={`${display.variable} ${sans.variable}`}><body>{children}</body></html>;
}
