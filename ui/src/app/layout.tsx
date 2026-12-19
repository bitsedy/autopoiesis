import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AUTOPOIESIS — Phylogenetic Mission Control",
  description:
    "Autonomous Darwinian software foundry evolving playable HTML5 micro-worlds inside Google Antigravity.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">{children}</body>
    </html>
  );
}
