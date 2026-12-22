import type { Metadata, Viewport } from "next";
import { Fredoka, Hanken_Grotesk } from "next/font/google";
import "./globals.css";

const display = Fredoka({ subsets: ["latin"], variable: "--display" });
const body = Hanken_Grotesk({ subsets: ["latin"], variable: "--body" });

export const metadata: Metadata = {
  title: "LOSERS GYM", description: "Ziele verfolgen, Beweise liefern, von Freunden richten lassen.",
  robots: { index: false }, icons: { icon: "/icon-192.png", apple: "/icon-180.png" },
  appleWebApp: { capable: true, title: "LOSERS GYM", statusBarStyle: "default" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#f6fafd" };

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="de" className={`${display.variable} ${body.variable}`}><body>{children}</body></html>;
}
