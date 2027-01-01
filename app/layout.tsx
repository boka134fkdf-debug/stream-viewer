import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import "./styles/shell.css";
import "./styles/library.css";
import "./styles/player.css";
import "./styles/overlays.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Stream Viewer",
  description: "Private streaming library",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark light",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0f0f11" },
    { media: "(prefers-color-scheme: light)", color: "#f6f5f2" },
  ],
};

// Resolve the saved appearance (system | light | dark) before first paint so there is no flash.
// Any legacy value from the old colour-mood themes falls back to "system".
const THEME_SCRIPT = `try{var p=localStorage.getItem("stream-viewer-theme");if(p!=="light"&&p!=="dark")p="system";var r=p==="system"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):p;var d=document.documentElement;d.dataset.themePref=p;d.dataset.theme=r;var c=r==="light"?"#f6f5f2":"#0f0f11";var m=document.querySelector('meta[name="theme-color"]');if(m){m.removeAttribute("media");m.setAttribute("content",c)}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
