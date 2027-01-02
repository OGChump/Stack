import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import StackThemeBoot from "@/components/StackThemeBoot";
import StackPwa from "@/components/StackPwa";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Stack",
  applicationName: "Stack",
  appleWebApp: {
    capable: true,
    title: "Stack",
    statusBarStyle: "black-translucent",
  },
  icons: { apple: [{ url: "/stack-apple-touch-icon.png", sizes: "180x180", type: "image/png" }] },
  description: "Track, organize, rate, and share the media you love.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#070A12",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <StackThemeBoot />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <StackPwa build={process.env.VERCEL_GIT_COMMIT_SHA} />
        {children}
      </body>
    </html>
  );
}

