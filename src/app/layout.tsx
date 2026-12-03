import type { Metadata } from "next";
import { Oswald, Inter } from "next/font/google";
import "./globals.css";
import AppNav from "@/components/app-nav";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const oswald = Oswald({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-oswald",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://bowl-app-omega.vercel.app"),
  title: "Pinfall — Tournament Hosting & Handicaps",
  openGraph: {
    title: "Pinfall",
    description: "Pattern-aware handicaps, tournament scoring, and verified bowler profiles.",
    images: ["/pinfall-og.png"],
    type: "website",
  },
  twitter: { card: "summary_large_image", images: ["/pinfall-og.png"] },
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "Pinfall", statusBarStyle: "black-translucent" },
  icons: { apple: "/apple-touch-icon.png" },
  description: "Pattern-aware handicaps, tournament scoring, and verified bowler profiles.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${oswald.variable} ${inter.variable}`} data-theme="dark" suppressHydrationWarning>
      <head>
        {/* Apply the saved light/dark choice before the first paint. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("pinfall-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`,
          }}
        />
      </head>
      <body className="antialiased sm:pl-56"><AppNav />
        {children}</body>
    </html>
  );
}
