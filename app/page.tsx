import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import SiteHeader from "@/app/components/site-header";
import ScrollMemory from "@/app/components/scroll-memory";
import HomeDiscovery from "@/app/components/home-discovery";
import { MOVIE_REGION_COOKIE, resolveMovieRegion } from "@/lib/movie-region";
import { SITE_DESCRIPTION, SITE_ICON_ALT, SITE_ICON_PATH, SITE_KEYWORDS, SITE_NAME } from "@/lib/site-metadata";
import { absoluteUrl } from "@/lib/site-url";
import { backdropUrl, getHomepageMovies, getMovieCollection, getMovies, isTmdbConfigured, MOVIE_GENRE_FILTERS, posterUrl } from "@/lib/tmdb";
import { genreHref } from "@/lib/urls";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ genre?: string; query?: string; collection?: string }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const activeGenre = MOVIE_GENRE_FILTERS.find(
    (genre) => genre.id === params.genre
  );
  const pageTitle = activeGenre
    ? `${activeGenre.name} Movies: Fan Ratings & PopScore Reviews`
    : "PopScore | Rate Movies Differently";
  const metadataTitle = activeGenre ? pageTitle : { absolute: pageTitle };
  const description = activeGenre
    ? `Browse ${activeGenre.name.toLowerCase()} movies with PopScore fan ratings, recommendations, and community reviews.`
    : SITE_DESCRIPTION;
  const canonical = activeGenre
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
  const [params, requestHeaders, cookieStore] = await Promise.all([searchParams, headers(), cookies()]);
  const region = resolveMovieRegion(requestHeaders, cookieStore.get(MOVIE_REGION_COOKIE)?.value);
  const today = new Date().toISOString().slice(0, 10);
  const query = params.query?.trim() ?? "";
  const activeGenre = MOVIE_GENRE_FILTERS.find(genre => genre.id === params.genre);
  const collectionId = params.collection?.trim() ?? "";
  const view = params.view === "trending" || params.view === "upcoming" ? params.view : undefined;
  const filtered = Boolean(collectionId || query || activeGenre);
  const curated = !filtered && !view;
  const collection = collectionId ? await getMovieCollection(collectionId).catch(() => null) : null;
  const [movies, trending, upcoming] = await Promise.all([
    collectionId
      ? collection?.parts ?? []
      : filtered ? getMovies(query, 160, activeGenre?.id, region).catch(() => []) : [],
    curated || (!filtered && view === "trending") ? getHomepageMovies("trending", region, today, Boolean(view)) : [],
    curated || (!filtered && view === "upcoming") ? getHomepageMovies("upcoming", region, today, Boolean(view)) : [],
  ]);
  const title = collectionId ? collection?.name ?? "Collection unavailable"
    : query ? `${activeGenre ? activeGenre.name + " " : ""}Search Results for "${query}"`
    : activeGenre ? `${activeGenre.name} Movies`
    : view === "upcoming" ? "Coming Soon" : "Trending Now";
  const displayMovies = filtered
    ? movies.filter(movie => collectionId || posterUrl(movie.poster_path) || backdropUrl(movie.backdrop_path, "w500"))
    : view === "upcoming" ? upcoming : trending;
  const returnParams = new URLSearchParams();
  if (query) returnParams.set("query", query);
  if (activeGenre) returnParams.set("genre", activeGenre.id);
  if (collectionId) returnParams.set("collection", collectionId);
  if (view && !filtered) returnParams.set("view", view);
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
    <main className="min-h-screen bg-slate-950 text-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeJsonLd) }} />
      <ScrollMemory />
      <div className="home-frame mx-auto max-w-[1500px] px-4 py-5 sm:px-8">
        <SiteHeader />
        <HomeDiscovery
          activeGenreId={activeGenre?.id}
          collectionId={collectionId}
          collectionName={collection?.name}
          curated={curated}
          initialQuery={query}
          missingToken={!isTmdbConfigured()}
          movies={displayMovies}
          returnTo={returnTo}
          title={title}
          today={today}
          trending={curated ? trending : []}
          upcoming={curated ? upcoming : []}
        />
      </div>
    </main>
  );
}
