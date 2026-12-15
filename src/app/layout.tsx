import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CutKit — Private, in-browser background remover",
  description:
    "Free, watermark-free background removal that runs 100% locally in your browser with ONNX / WebGPU. No uploads, no sign-up, no paywall.",
  icons: {
    icon: "/logo.png",
    apple: "/logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetBrainsMono.variable} dark`}>
      <body className="bg-obsidian font-sans text-zinc-50 antialiased">{children}</body>
    </html>
  );
}
