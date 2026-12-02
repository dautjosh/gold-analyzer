
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gold AI Analyzer",
  description:
    "AI-powered XAUUSD market analysis, technical indicators and Smart Money Concepts.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
