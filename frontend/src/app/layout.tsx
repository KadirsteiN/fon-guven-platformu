import type { Metadata } from "next";
import { IBM_Plex_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import AppShell from "@/components/AppShell";
import SplashScreen from "@/components/SplashScreen";
import Footer from "@/components/Footer";

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Fon Güven & Şeffaflık Platformu | TÜBİTAK 2209-A",
  description:
    "Kişisel Finans, Yatırım Fonları, Finansal Şeffaflık ve Fonlara Güven Platformu (TÜBİTAK 2209-A Araştırma Projesi)",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="tr"
      suppressHydrationWarning
      className={`${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
    >
      <body className="flex flex-col min-h-screen font-sans">
        <SplashScreen />
        <AppShell>{children}</AppShell>
        <Footer />
      </body>
    </html>
  );
}
