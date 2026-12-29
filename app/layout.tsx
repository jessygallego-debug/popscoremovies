import Link from "next/link";
import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import AuthRedirectHandler from "@/app/components/auth-redirect-handler";
import { PopFileProvider } from "@/app/components/popfile-provider";
import { WatchlistMembershipProvider } from "@/app/components/watchlist-membership-provider";
import {
  SITE_APPLE_ICON_PATH,
  SITE_DESCRIPTION,
  SITE_ICON_ALT,
  SITE_ICON_PATH,
  SITE_KEYWORDS,
  SITE_NAME,
} from "@/lib/site-metadata";
import { absoluteUrl, getSiteUrl } from "@/lib/site-url";
import "./globals.css";

const siteImage = {
  url: absoluteUrl(SITE_ICON_PATH),
  width: 256,
  height: 256,
  alt: SITE_ICON_ALT,
};
const browserIconPath = `${SITE_ICON_PATH}?v=popscore-popcorn-20260811`;
const fallbackFaviconPath = "/favicon.ico?v=popscore-popcorn-20260811";
const appleIconPath = `${SITE_APPLE_ICON_PATH}?v=popscore-popcorn-20260811`;

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: SITE_NAME,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  keywords: SITE_KEYWORDS,
  alternates: {
    canonical: absoluteUrl("/"),
  },
  icons: {
    icon: [
      { url: browserIconPath, type: "image/png", sizes: "256x256" },
      { url: fallbackFaviconPath, sizes: "any" },
    ],
    shortcut: browserIconPath,
    apple: [{ url: appleIconPath, type: "image/png", sizes: "180x180" }],
  },
  openGraph: {
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [siteImage],
    siteName: SITE_NAME,
    type: "website",
    url: absoluteUrl("/"),
  },
  twitter: {
    card: "summary",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [siteImage],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <head>
        <link rel="preconnect" href="https://image.tmdb.org" />
        <link
          rel="icon"
          href={browserIconPath}
          type="image/png"
          sizes="256x256"
        />
        <link
          rel="shortcut icon"
          href={browserIconPath}
          type="image/png"
          sizes="256x256"
        />
        <link rel="icon" href={fallbackFaviconPath} sizes="any" />
        <link
          rel="apple-touch-icon"
          href={appleIconPath}
          type="image/png"
          sizes="180x180"
        />
      </head>
      <body className="min-h-full flex flex-col">
        <PopFileProvider>
          <WatchlistMembershipProvider>
            <AuthRedirectHandler />
            {children}
          </WatchlistMembershipProvider>
        </PopFileProvider>
        <footer className="mt-auto flex flex-wrap justify-center gap-x-5 p-5 text-sm text-slate-300">
          {Object.entries({privacy:"Privacy & visibility",terms:"Community guidelines",support:"Support & deletion",credits:"Credits"}).map(([id,label])=><Link className="inline-flex min-h-11 items-center hover:underline" key={id} href={"/help#"+id}>{label}</Link>)}
        </footer>
        <Analytics />
      </body>
    </html>
  );
}
