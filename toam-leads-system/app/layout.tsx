import type { Metadata } from "next";
import { Heebo } from "next/font/google";
import "./globals.css";

// Interim font: the live site's licensed "afek" webfont can't be loaded
// cross-origin into this embed (no Access-Control-Allow-Origin on its font
// files — verified 2026-07-22, see phase0-requirements-checklist.md item 15).
// Heebo is a close, freely-licensed Hebrew font used until the real files +
// license confirmation arrive from the client.
const heebo = Heebo({
  variable: "--font-heebo",
  subsets: ["hebrew", "latin"],
  weight: ["400", "500", "700"],
});

export const metadata: Metadata = {
  title: "פנייה לתואם מימון",
  description: "טופס פנייה לבחינת בקשת מימון — תואם מימון",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="he" dir="rtl" className={`${heebo.variable} antialiased`}>
      <body className="min-h-full" style={{ fontFamily: "afek, var(--font-heebo), sans-serif" }}>
        {children}
      </body>
    </html>
  );
}
