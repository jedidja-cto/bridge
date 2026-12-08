import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/AppHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bridge | School workspace",
  description: "Offline-ready school attendance and assessment workspace.",
  applicationName: "Bridge",
  manifest: "/manifest.webmanifest",
  themeColor: "#1B6B3A",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="en"><body><AppHeader />{children}</body></html>;
}
