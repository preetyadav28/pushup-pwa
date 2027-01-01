import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import MobileGate from "@/components/MobileGate";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import HomeScreenSync from "@/components/HomeScreenSync";
import PreviewBanner from "@/components/PreviewBanner";

export const metadata: Metadata = {
  title: "Pushup Tracker",
  description: "Camera-based pushup tracking with anti-cheat validation.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Pushups",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0f14",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <PreviewBanner />
          <div className="app-shell">{children}</div>
          <HomeScreenSync />
        </AuthProvider>
        <MobileGate />
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
