import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "FOLLOWMATRIX — Master Your Instagram Connections",
  description:
    "Discover who doesn't follow you back, mutuals, and follow trends in a luxury Instagram Analytics Extension — 100% browser-local.",
  icons: {
    icon: [{ url: "/extension-icon.png", type: "image/png", sizes: "128x128" }],
    shortcut: "/extension-icon.png",
    apple: "/extension-icon.png",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="scroll-smooth">
      <body className="bg-[#03040c] text-white min-h-screen antialiased selection:bg-purple-500/40 selection:text-white">
        {children}
      </body>
    </html>
  );
}
