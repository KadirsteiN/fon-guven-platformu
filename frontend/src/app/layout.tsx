import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import AppShell from "@/components/AppShell";
import SplashScreen from "@/components/SplashScreen";
import Footer from "@/components/Footer";
import SmoothScrollProvider from "@/components/motion/SmoothScrollProvider";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "latin-ext"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Fon Güven | TEFAS fon analizi ve şeffaflık platformu",
  description:
    "TEFAS yatırım fonlarını gerçek verilerle analiz edin: performans, risk, maliyet, şeffaflık puanı, resmî bültenler ve mevzuat kanıtları tek yerde.",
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
      className={`${jakarta.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        {/* Tema ilk boyamadan önce uygulanır (yanıp sönmeyi önler) */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}",
          }}
        />
      </head>
      <body className="flex flex-col min-h-screen font-sans">
        <SmoothScrollProvider>
          <SplashScreen />
          <AppShell>{children}</AppShell>
          <Footer />
        </SmoothScrollProvider>
      </body>
    </html>
  );
}
