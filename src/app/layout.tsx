import type { Metadata, Viewport } from "next";
import { Suspense, type ReactNode } from "react";
import { BRAND } from "@/config";
import { Footer, Header } from "@/ui/chrome";
import { DropAnywhere } from "@/ui/drop";
import { PageFade } from "@/ui/page-fade";
import { drawing, main, marker, text } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  // Read when the site is built, because most pages are prepared then. Set APP_URL for the build too.
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
  title: { default: `${BRAND.name}: 3D printing by people near you`, template: `%s | ${BRAND.name}` },
  description: "Order a ready-made design, upload your own 3D file for a price, or have a part designed. Printed by makers across Australia.",
  applicationName: BRAND.name,
  formatDetection: { telephone: false },
  openGraph: { siteName: BRAND.name, locale: "en_AU", type: "website" },
  twitter: { card: "summary_large_image" },
};
export const viewport: Viewport = { themeColor: "#ffffff" };

/**
 * What a link preloads must be the same for everybody. The header reads cookies, and without this every link on screen
 * makes the server draw a page for one person who may never open it.
 */
export const ensureStatic = "shell";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-AU" className={`${main.variable} ${text.variable} ${marker.variable} ${drawing.variable}`}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-control focus:bg-go focus:px-5 focus:py-3 focus:font-bold">Skip to the page</a>
        <Header />
        <main id="main" tabIndex={-1} className="outline-none">{children}</main>
        <Footer />
        <Suspense><DropAnywhere /></Suspense>
        <Suspense><PageFade /></Suspense>
      </body>
    </html>
  );
}
