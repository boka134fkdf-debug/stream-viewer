import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Khmer } from "next/font/google";
import { LangProvider } from "../lib/i18n";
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

const notoKhmer = Noto_Sans_Khmer({
  subsets: ["khmer"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-khmer",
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

// Resolve saved appearance, surface material, and language before first paint (no flash).
const THEME_SCRIPT = `try{var d=document.documentElement;var p=localStorage.getItem("stream-viewer-theme");if(p!=="light"&&p!=="dark")p="system";var r=p==="system"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):p;d.dataset.themePref=p;d.dataset.theme=r;var s=localStorage.getItem("stream-viewer-surface");d.dataset.surface=s==="solid"?"solid":"glass";var l=localStorage.getItem("stream-viewer-lang");if(l==="en"||l==="km"||l==="vi"||l==="zh"){d.lang=l==="zh"?"zh-CN":l}var c=r==="light"?"#f6f5f2":"#0f0f11";var m=document.querySelector('meta[name="theme-color"]');if(m){m.removeAttribute("media");m.setAttribute("content",c)}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${notoKhmer.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <LangProvider>{children}</LangProvider>
      </body>
    </html>
  );
}
