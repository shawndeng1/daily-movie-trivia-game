import type { Metadata } from "next";
import "@fontsource/dm-serif-display/latin-400.css";
import "@fontsource/dm-serif-display/latin-400-italic.css";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./globals.css";
export const metadata: Metadata = {
  metadataBase: new URL(process.env.AUTH_BASE_URL || "http://localhost:3000"),
  openGraph: {
    title: "Cast Call — Daily Movie Trivia",
    description: "Seven films, seven chances to name a credited performer.",
    images: [{ url: "/art/camera.webp", alt: "Vintage motion picture camera" }],
    type: "website",
  },
  twitter: { card: "summary_large_image" },
  title: "Cast Call — Daily Movie Trivia",
  description:
    "Seven films. Name a cast member from each movie and earn more points for rarer answers.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
