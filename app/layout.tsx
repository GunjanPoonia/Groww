import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Groww MF FAQ Assistant",
  description: "Facts-only mutual fund answers from official public sources.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
