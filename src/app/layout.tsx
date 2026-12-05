import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Photobooth Natal 2026 · PPGT Makassar Timur",
  description: "Photobooth Christmas Celebration PPGT Klasis Makassar Timur 2026.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
