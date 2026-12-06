import type { Metadata, Viewport } from "next";
import { Inter_Tight } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";

// One face for everything, as on alvin-lim.com; figures use tabular-nums (docs/ui-unify.md).
const sans = Inter_Tight({ subsets: ["latin"], variable: "--font-inter-tight", display: "swap" });

export const metadata: Metadata = {
  title: "CHAINSTOX — Market Intelligence System",
  description: "Research terminal and explorable company economics reports",
  appleWebApp: { capable: true, title: "CHAINSTOX", statusBarStyle: "black-translucent" }
};

// viewport-fit=cover lets the page run under the notch; globals.css pads the shell with env(safe-area-inset-*).
export const viewport: Viewport = {
  themeColor: "#08090A",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={sans.variable}>
      <body><Suspense fallback={<div className="app-route-loading" role="status">Loading research context…</div>}>{children}</Suspense></body>
    </html>
  );
}
