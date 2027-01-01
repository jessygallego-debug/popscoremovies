import type { Metadata } from "next";
import { Suspense } from "react";
import { cookies, headers } from "next/headers";
import EmojiIcon from "@/app/components/emoji-icon";
import SiteHeader from "@/app/components/site-header";
import ScrollMemory from "@/app/components/scroll-memory";
import HomeDiscovery from "@/app/components/home-discovery";
import { getTopRatedMovies } from "@/lib/home-top-rated";
import { MOVIE_REGION_COOKIE, resolveMovieRegion } from "@/lib/movie-region";
import { SITE_DESCRIPTION, SITE_ICON_ALT, SITE_ICON_PATH, SITE_KEYWORDS, SITE_NAME } from "@/lib/site-metadata";
import { absoluteUrl } from "@/lib/site-url";
import { backdropUrl, getHomepageMovies, getMovieCollection, getMovies, isTmdbConfigured, MOVIE_GENRE_FILTERS, posterUrl } from "@/lib/tmdb";
import { genreHref } from "@/lib/urls";
import { getSiteEngagementTotals } from "@/lib/site-stats";

async function HomepageTotals() {
  const { totalMoviesRated, totalRatings } = await getSiteEngagementTotals();
  if (!totalMoviesRated && !totalRatings) return null;

  return (
    <ul aria-label="PopScore community totals" className="flex justify-end gap-x-2 gap-y-1 whitespace-nowrap text-[10px] text-slate-300 sm:gap-x-4 sm:text-xs lg:flex-wrap [&_img]:size-3.5 sm:[&_img]:size-4">
      <li className="inline-flex items-center gap-1 sm:gap-1.5">
        <EmojiIcon emoji="🎬" size={16} />
        <span><strong className="font-black tabular-nums text-yellow-300">{totalMoviesRated.toLocaleString("en-US")}</strong> movies rated</span>
      </li>
      <li className="inline-flex items-center gap-1 sm:gap-1.5">
        <EmojiIcon emoji="🍿" size={16} />
        <span><strong className="font-black tabular-nums text-yellow-300">{totalRatings.toLocaleString("en-US")}</strong> <span className="sr-only min-[375px]:not-sr-only">total </span>ratings</span>
      </li>
    </ul>
  );
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ genre?: string; query?: string; collection?: string; view?: string }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const activeGenre = MOVIE_GENRE_FILTERS.find(
    (genre) => genre.id === params.genre
  );
  const topRated = params.view === "top-rated" && !params.query && !params.collection;
  const pageTitle = topRated
    ? `Top Rated ${activeGenre ? activeGenre.name + " " : ""}Movies on PopScore`
    : activeGenre
    ? `${activeGenre.name} Movies: Fan Ratings & PopScore Reviews`
    : "PopScore | Rate Movies Differently";
  const metadataTitle = activeGenre ? pageTitle : { absolute: pageTitle };
  const description = topRated
    ? "Browse up to 50 movies rated 90% or higher by the PopScore community."
    : activeGenre
    ? `Browse ${activeGenre.name.toLowerCase()} movies with PopScore fan ratings, recommendations, and community reviews.`
    : SITE_DESCRIPTION;
  const canonical = topRated
    ? absoluteUrl(activeGenre ? `/?view=top-rated&genre=${activeGenre.id}` : "/?view=top-rated")
    : activeGenre
    ? absoluteUrl(genreHref(activeGenre.name))
    : absoluteUrl("/");
  const image = {
    url: absoluteUrl(SITE_ICON_PATH),
    width: 256,
    height: 256,
    alt: SITE_ICON_ALT,
  };

  return {
    title: metadataTitle,
    description,
    keywords: activeGenre
      ? [
          `${activeGenre.name.toLowerCase()} movies`,
          `${activeGenre.name.toLowerCase()} movie recommendations`,
          `${activeGenre.name.toLowerCase()} movie ratings`,
          ...SITE_KEYWORDS,
        ]
      : SITE_KEYWORDS,
    alternates: {
      canonical,
    },
    openGraph: {
      title: pageTitle,
      description,
      images: [image],
      type: "website",
      url: canonical,
    },
    twitter: {
      card: "summary",
      title: pageTitle,
      description,
      images: [image],
    },
  };
}

export default async function Home({ searchParams }: {
  searchParams: Promise<{ genre?: string; query?: string; collection?: string; view?: string }>;
}) {
  const params = await searchParams;
  const today = new Date().toISOString().slice(0, 10);
  const query = params.query?.trim() ?? "";
  const activeGenre = MOVIE_GENRE_FILTERS.find(genre => genre.id === params.genre);
  const collectionId = params.collection?.trim() ?? "";
  const view = params.view === "trending" || params.view === "upcoming" || params.view === "top-rated" ? params.view : undefined;
  const topRated = view === "top-rated" && !query && !collectionId;
  const filtered = Boolean(collectionId || query || activeGenre);
  const curated = !filtered && !view;
  // Collections, title searches, global trends and rankings ignore country.
  const needsRegion = !collectionId && !query && !topRated && (activeGenre || view !== "trending");
  const region = needsRegion ? resolveMovieRegion(await headers(), (await cookies()).get(MOVIE_REGION_COOKIE)?.value) : "";
  const collection = collectionId ? await getMovieCollection(collectionId).catch(() => null) : null;
  const [movies, trending, upcoming, ranking] = await Promise.all([
    collectionId
      ? collection?.parts ?? []
      : filtered && !topRated ? getMovies(query, 160, activeGenre?.id, region).catch(() => []) : [],
    curated || (!filtered && view === "trending") ? getHomepageMovies("trending", region, today, Boolean(view)) : [],
    curated || (!filtered && view === "upcoming") ? getHomepageMovies("upcoming", region, today, Boolean(view)) : [],
    topRated ? getTopRatedMovies(today, 50, activeGenre?.id).catch(() => null) : undefined,
  ]);
  const title = topRated ? "Top Rated on PopScore"
    : collectionId ? collection?.name ?? "Collection unavailable"
    : query ? `${activeGenre ? activeGenre.name + " " : ""}Search Results for "${query}"`
    : activeGenre ? `${activeGenre.name} Movies`
    : view === "upcoming" ? "Coming Soon" : "Trending Now";
  const displayMovies = topRated ? ranking?.map(entry => entry.movie) ?? []
    : filtered
    ? movies.filter(movie => collectionId || posterUrl(movie.poster_path) || backdropUrl(movie.backdrop_path, "w500"))
    : view === "upcoming" ? upcoming : trending;
  const returnParams = new URLSearchParams();
  if (view && (!filtered || topRated)) returnParams.set("view", view);
  if (query) returnParams.set("query", query);
  if (activeGenre) returnParams.set("genre", activeGenre.id);
  if (collectionId) returnParams.set("collection", collectionId);
  const returnTo = returnParams.size ? `/?${returnParams}#trending` : "/";

  const homeJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: absoluteUrl("/"),
    description: SITE_DESCRIPTION,
    image: absoluteUrl(SITE_ICON_PATH),
    publisher: {
      "@type": "Organization",
      name: SITE_NAME,
      logo: {
        "@type": "ImageObject",
        url: absoluteUrl(SITE_ICON_PATH),
        width: 256,
        height: 256,
      },
    },
    potentialAction: {
      "@type": "SearchAction",
      target: `${absoluteUrl("/")}?query={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };

  return (
    <main className="min-h-screen bg-background text-foreground">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeJsonLd) }} />
      <ScrollMemory />
      <div className="home-frame mx-auto max-w-[1500px] px-4 py-5 sm:px-8">
        <SiteHeader />
        <HomeDiscovery
          activeGenreId={activeGenre?.id}
          collectionId={collectionId}
          collectionName={collection?.name}
          curated={curated}
          totals={curated ? <Suspense fallback={null}><HomepageTotals /></Suspense> : undefined}
          initialQuery={query}
          missingToken={!isTmdbConfigured()}
          movies={displayMovies}
          returnTo={returnTo}
          title={title}
          today={today}
          topRated={topRated}
          rankingUnavailable={ranking === null}
          rankedScores={ranking ? Object.fromEntries(ranking.map(entry => [entry.movie.id, entry.score])) : undefined}
          trending={curated ? trending : []}
          upcoming={curated ? upcoming : []}
        />
      </div>
    </main>
  );
}
