import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stream Viewer",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover", // draw under the iPhone notch; CSS handles safe areas
  themeColor: "#17131d",
};

// Apply the saved colour mood before first paint, so there is no flash of the default theme.
const THEME_SCRIPT = `try{var t=localStorage.getItem("stream-viewer-theme");if(t&&/^(cozy|light|lavender|ocean|mint|sunset)$/.test(t)){document.documentElement.dataset.theme=t}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
