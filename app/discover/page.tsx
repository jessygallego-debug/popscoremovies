import Link from "next/link";
import type { Metadata } from "next";
import ScrollMemory from "@/app/components/scroll-memory";
import SiteHeader from "@/app/components/site-header";
import DiscoverClient from "@/app/discover/discover-client";
import {
  MOVIE_FILTER_GENRES,
  normalizeMovieFilterGenreKey,
} from "@/lib/profile-config";
import {
  SITE_ICON_ALT,
  SITE_ICON_PATH,
  SITE_KEYWORDS,
} from "@/lib/site-metadata";
import { absoluteUrl } from "@/lib/site-url";

const discoverTitle = "Movie Match | PopScore";
const discoverDescription =
  "Find personalized movie matches by genre, era, language, and region based on movies you rated, so your next watch fits your taste.";
const discoverImage = {
  url: absoluteUrl(SITE_ICON_PATH),
  width: 256,
  height: 256,
  alt: SITE_ICON_ALT,
};

export const metadata: Metadata = {
  title: { absolute: discoverTitle },
  description: discoverDescription,
  keywords: [
    "discover movies to watch",
    "personalized movie matches",
    "movie recommendation site",
    "best movies by genre",
    ...SITE_KEYWORDS,
  ],
  alternates: {
    canonical: absoluteUrl("/discover"),
  },
  openGraph: {
    title: discoverTitle,
    description: discoverDescription,
    images: [discoverImage],
    type: "website",
    url: absoluteUrl("/discover"),
  },
  twitter: {
    card: "summary",
    title: discoverTitle,
    description: discoverDescription,
    images: [discoverImage],
  },
};

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<{ genre?: string; ratedMovie?: string }>;
}) {
  const params = await searchParams;
  const requestedGenre = normalizeMovieFilterGenreKey(params.genre);
  const initialGenre = requestedGenre || MOVIE_FILTER_GENRES[0].key;
  const ratedMovieId = Number(params.ratedMovie);
  const recentlyRatedMovieId =
    Number.isSafeInteger(ratedMovieId) && ratedMovieId > 0
      ? ratedMovieId
      : undefined;

  return (
    <main className="min-h-screen bg-background overflow-hidden text-foreground">
      <ScrollMemory />
      <section className="home-frame relative mx-auto max-w-[1500px] px-5 py-6 sm:px-8">
        <SiteHeader />
        <header className="mb-5 pt-5 sm:pt-6">
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Movie <span className="text-yellow-400">Match</span></h1>
          <p className="mt-1 text-sm text-slate-300 sm:text-base">Browse popular picks or find movie matches based on your ratings.</p>
        </header>
        <DiscoverClient
          initialGenre={initialGenre}
          hasRequestedGenre={Boolean(requestedGenre)}
          recentlyRatedMovieId={recentlyRatedMovieId}
        />
        <Link href="/in-flight" className="mt-6 inline-flex min-h-11 items-center text-sm font-bold text-yellow-300 hover:text-yellow-200">In-Flight Movies</Link>
      </section>
    </main>
  );
}
