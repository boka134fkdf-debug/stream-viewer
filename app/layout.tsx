import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono-face",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Stream Viewer",
  description: "Private cinema streaming library",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#06060a",
};

// Apply the saved colour mood & UI surface style before first paint, so there is no flash.
const THEME_SCRIPT = `try{var t=localStorage.getItem("stream-viewer-theme");if(t&&/^(cozy|light|lavender|ocean|mint|sunset)$/.test(t)){document.documentElement.dataset.theme=t}var s=localStorage.getItem("stream-viewer-style");if(s&&/^(liquid|glass|glassmorphism|cinema|minimal)$/.test(s)){document.documentElement.dataset.style=s}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
