import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  preload: false,
});

export const metadata: Metadata = {
  title: "Kandydat.ai — rozmowa rekrutacyjna",
  description:
    "Zapytaj o doświadczenie Sebastiana Klisia w tworzeniu aplikacji frontendowych, jego projekty i technologie.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pl"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
