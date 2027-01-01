import { cache } from "react";

import SpoilerText from "@/app/components/spoiler-text";
import { hasSpoiler } from "@/lib/review-comments";
import type { Metadata } from "next";
import { secondarySubscriptions } from "@/lib/secondary-subscriptions";
import { allowStreamingCheck } from "@/lib/streaming-interaction";
import CheckServices from "./check-services";
import { cookies, headers } from "next/headers";
import { MOVIE_REGION_COOKIE, resolveMovieRegion } from "@/lib/movie-region";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import MovieReviewComment from "@/app/components/movie-review-comment";
import AddToWatchlistButton from "@/app/components/add-to-watchlist-button";
import BrandHomeLink from "@/app/components/brand-home-link";
import { MovieDetailsClose } from "@/app/components/scroll-memory";
import EmojiIcon from "@/app/components/emoji-icon";
import MoviePosterImage from "@/app/components/movie-poster-image";
import MoviePosterViewer from "./movie-poster-viewer";
import { safeReturnPath } from "@/lib/rating-draft";
import PopScoreDisplay from "@/app/components/popscore-display";
import ProfileMenu from "@/app/components/profile-menu";
import ProfileUsernameLink from "@/app/components/profile-username-link";
import { MovieRatingSharePanel } from "@/app/components/share-rating-button";
import TrailerModalButton from "@/app/components/trailer-modal-button";
import {
  getMovieAggregateRatingForSeo,
  getMovieFanReviews,
} from "@/lib/fan-reviews-store";
import { getPublicCommunityDiscussionsForMovie } from "@/lib/community-discussions-public";
import { SITE_KEYWORDS } from "@/lib/site-metadata";
import { getPopScoreTitle } from "@/lib/popscore-presentation";
import { absoluteUrl, truncateDescription } from "@/lib/site-url";
import {
  backdropUrl,
  formatReleaseMonthYear,
  getMovie as loadMovie,
  getMovieWatchProviders,
  isTmdbConfigured,
  type MovieWatchProviders,
  movieFilterGenreNames,
  posterUrl,
} from "@/lib/tmdb";
import {
  movieRegionLabel,
} from "@/lib/movie-locale";
import { discussionHref, genreHref, movieHref } from "@/lib/urls";

export const revalidate = 3600;

// Share the parsed details between metadata, canonical redirect and render.
export const getMovie = cache((id: string) => loadMovie(id, { reuseParsed: true }));

type MovieDetails = NonNullable<Awaited<ReturnType<typeof getMovie>>>;
type MovieDetailSearchParams = {
  preferredRegion?: string;
  region?: string;
  returnTo?: string;
  trailer?: string;
};

function getTrailer(movie: NonNullable<Awaited<ReturnType<typeof getMovie>>>) {
  const videos = movie.videos?.results ?? [];
  const youtubeVideos = videos.filter((video) => video.site === "YouTube");
  const trailer =
    youtubeVideos.find(
      (video) => video.official && video.type === "Trailer"
    ) ??
    youtubeVideos.find((video) => video.type === "Trailer") ??
    youtubeVideos.find((video) => video.type === "Teaser") ??
    youtubeVideos[0];

  return trailer ?? null;
}

function movieDescription(movie: MovieDetails) {
  return truncateDescription(
    `See ratings, reviews, comments, and the PopScore for ${movieTitle(
      movie
    )}. Rate the movie and share your thoughts.`
  );
}

function movieTitle(movie: MovieDetails) {
  const releaseYear = movie.release_date?.slice(0, 4);

  return releaseYear && !movie.title.endsWith(`(${releaseYear})`)
    ? `${movie.title} (${releaseYear})`
    : movie.title;
}

function movieCanonical(movie: MovieDetails) {
  return absoluteUrl(movieHref(movie));
}

export async function generateMovieMetadata(id: string): Promise<Metadata> {
  const movie = await getMovie(id);

  if (!movie) {
    return {
      title: "Movie",
      robots: {
        index: false,
        follow: true,
      },
    };
  }

  const title = `${movieTitle(movie)} PopScore Rating and Fan Reviews`;
  const description = movieDescription(movie);
  const image = posterUrl(movie.poster_path) ?? backdropUrl(movie.backdrop_path);
  const canonical = movieCanonical(movie);

  return {
    title,
    description,
    keywords: [
      `${movie.title} reviews`,
      `${movie.title} ratings`,
      `${movie.title} PopScore`,
      "movie reviews and ratings",
      "rate movies online",
      ...SITE_KEYWORDS,
    ],
    alternates: {
      canonical,
    },
    openGraph: {
      title,
      description,
      type: "video.movie",
      url: canonical,
      images: image
        ? [
            {
              url: image,
              alt: `${movie.title} movie poster`,
            },
          ]
        : undefined,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      images: image ? [image] : undefined,
    },
  };
}

function movieJsonLd({
  aggregateRating,
  canonical,
  fanReviews,
  movie,
  poster,
}: {
  aggregateRating: Awaited<ReturnType<typeof getMovieAggregateRatingForSeo>>;
  canonical: string;
  fanReviews: Awaited<ReturnType<typeof getMovieFanReviews>>;
  movie: MovieDetails;
  poster: string | null;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Movie",
    actor: movie.credits?.cast?.slice(0, 8).map((actor) => ({
      "@type": "Person",
      name: actor.name,
    })),
    aggregateRating: aggregateRating
      ? {
          "@type": "AggregateRating",
          bestRating: 100,
          ratingCount: aggregateRating.count,
          ratingValue: aggregateRating.score,
          worstRating: 0,
        }
      : undefined,
    datePublished: movie.release_date || undefined,
    description: movieDescription(movie),
    director: movie.credits?.crew
      ?.filter((crewMember) => crewMember.job === "Director")
      .map((director) => ({
        "@type": "Person",
        name: director.name,
      })),
    genre: movie.genres.map((genre) => genre.name),
    image: poster ?? undefined,
    name: movie.title,
    review: fanReviews.filter(review => !hasSpoiler(review.reviewComment)).slice(0, 5).map((review) => ({
      "@type": "Review",
      author: {
        "@type": "Person",
        name: review.username,
      },
      datePublished: review.createdAt,
      itemReviewed: {
        "@type": "Movie",
        name: movie.title,
      },
      reviewBody: review.reviewComment,
      reviewRating: {
        "@type": "Rating",
        bestRating: 100,
        ratingValue: review.popscore,
        worstRating: 0,
      },
    })),
    url: canonical,
  };
}

function formatFanReviewDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function WhereToWatchSection({
  watchProviders,
  region,
  lookupId,
}: {
  watchProviders: MovieWatchProviders | null;
  region: string;
  lookupId: string | null;
}) {
  // Bind the title and region to the rendered page, never to submitted IDs.
  async function checkAction() {
    "use server";
    if (!lookupId || !allowStreamingCheck(await headers())) return null;
    let available = false;
    const listings = await getMovieWatchProviders(lookupId, region, (title, country, sparse) =>
      secondarySubscriptions(title, country, sparse, () => { available = true; })
    );
    if (!available) return null;
    return listings?.groups.flatMap(group =>
      group.providers.filter(p => p.providerId < 0).map(p => p.providerName)
    ) ?? [];
  }
  return (
    <section id="where-to-watch" aria-labelledby="where-to-watch-title" tabIndex={-1} className="mt-4 w-fit max-w-full scroll-mt-6 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="where-to-watch-title" className="text-lg font-black text-white">Where to Watch</h2>
        <p className="text-xs font-black uppercase tracking-[0.16em] text-yellow-300">
          {movieRegionLabel(watchProviders?.region ?? region)}
        </p>
      </div>

      <div className="mt-2 divide-y divide-white/10">
        {watchProviders?.groups.map((group) => (
          <div key={group.availability} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0">
            <h3 className="text-sm font-black text-gray-200">{group.label}</h3>
            <div className="flex min-w-0 flex-1 basis-24 flex-wrap gap-2">
              {group.providers.map((provider) => {
                const logo = posterUrl(provider.logoPath, "w92");

                return logo ? (
                  <Image
                    key={provider.providerId}
                    src={logo}
                    alt={provider.providerName}
                    title={provider.providerName}
                    width={40}
                    height={40}
                    className="size-10 rounded-lg border border-white/10 bg-white/10 object-contain"
                    unoptimized
                  />
                ) : (
                  <span
                    key={provider.providerId}
                    title={provider.providerId < 0 ? "Streaming availability from Movie of the Night" : undefined}
                    className="inline-flex min-h-10 max-w-full items-center break-words rounded-lg border border-white/10 bg-black/35 px-2 text-xs font-bold text-gray-100"
                  >
                    {provider.providerName}
                  </span>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {!watchProviders ? (
        <p className="text-sm text-slate-300">No watch providers are currently listed for this country.</p>
      ) : null}
      {lookupId && <CheckServices key={lookupId + region} checkAction={checkAction} />}
    </section>
  );
}

async function readProviderListings(id:string, watchRegion:string){
  // Rendering, prefetching and crawling must never spend secondary API quota.
  let canCheck = false;
  const watchProviders = await getMovieWatchProviders(
    id, watchRegion, (title, region, sparse) => {
      canCheck = sparse && Boolean(process.env.MOVIE_OF_THE_NIGHT_API_KEY);
      return secondarySubscriptions(title, region, false, () => { canCheck = false; });
    }
  ).catch(() => null);
  return {canCheck,watchProviders};
}

export async function MovieDetailPage({
  id,
  searchParams,
}: {
  id: string;
  searchParams: Promise<MovieDetailSearchParams>;
}) {
  const [queryParams, requestHeaders, movie, fanReviews, aggregateRating, relatedDiscussions, cookieStore] = await Promise.all([
    searchParams,
    headers(),
    getMovie(id),
    getMovieFanReviews(id),
    getMovieAggregateRatingForSeo(id),
    getPublicCommunityDiscussionsForMovie(id, 3),
    cookies(),
  ]);

  if (!movie && isTmdbConfigured()) {
    notFound();
  }

  if (!movie) {
    return (
      <main className="min-h-screen bg-background px-5 py-8 text-foreground sm:px-8 sm:py-12">
        <section className="mx-auto max-w-4xl">
          <div className="flex flex-wrap items-start justify-between gap-4 pr-14">
            <BrandHomeLink />
            <ProfileMenu />
          </div>
          <div className="mt-8 rounded-lg border border-yellow-500/40 bg-yellow-400/10 p-5 text-yellow-100">
            Add `TMDB_API_TOKEN` to your environment to load movie details.
          </div>
        </section>
      </main>
    );
  }

  const backdrop = backdropUrl(movie.backdrop_path);
  const poster = posterUrl(movie.poster_path) ?? backdrop;
  const heroArtwork = backdrop ?? poster;
  const filterGenreNames = movieFilterGenreNames(movie);
  const releaseDate = movie.release_date
    ? formatReleaseMonthYear(movie.release_date)
    : "";
  const runtime = movie.runtime
    ? `${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m`
    : null;
  const mainActors =
    movie.credits?.cast
      ?.slice().sort((a, b) => a.order - b.order)
      .slice(0, 5)
      .map((actor) => actor.name) ?? [];
  const directors = Array.from(
    new Set(
      movie.credits?.crew
        ?.filter((crewMember) => crewMember.job === "Director")
        .map((crewMember) => crewMember.name) ?? []
    )
  );
  const closeHref = safeReturnPath(queryParams.returnTo);
  const moviePath = movieHref(movie);
  const rateHref = `/rate?movie=${movie.id}&returnTo=${encodeURIComponent(
    closeHref
  )}`;
  const trailer = getTrailer(movie);
  const watchRegion = resolveMovieRegion(requestHeaders, queryParams.region || cookieStore.get(MOVIE_REGION_COOKIE)?.value || queryParams.preferredRegion);
  const {canCheck,watchProviders}=await readProviderListings(String(movie.id),watchRegion);
  const secondaryAction = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-yellow-400/50 bg-black/60 px-2.5 py-2 text-sm md:px-3 font-bold text-yellow-300 transition hover:border-yellow-300 hover:bg-yellow-400/10";
  const overview = movie.overview || "No overview is available for this movie.";
  const preview = overview.length > 150 ? overview.slice(0, 151).replace(/\s+\S*$/, "") : overview;
  const canonical = movieCanonical(movie);
  const schema = movieJsonLd({
    aggregateRating,
    canonical,
    fanReviews,
    movie,
    poster,
  });

  return (
    <main className="min-h-screen bg-background text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
      />
      <section className="relative px-4 pb-8 pt-4 sm:px-8 sm:py-12">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[28rem] sm:h-[42rem]">
          {heroArtwork ? (
            <Image
              src={heroArtwork}
              alt=""
              fill
              priority
              sizes="100vw"
              className="object-cover object-top opacity-40"
              unoptimized
            />
          ) : null}

          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/65 to-background/30" />
        </div>

        <div className="relative mx-auto max-w-6xl">
          <MovieDetailsClose
            href={closeHref}
            className="absolute right-0 top-0 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-lg font-black text-gray-300 transition hover:border-yellow-400/50 hover:bg-yellow-400/10 hover:text-yellow-300"
          />

          <div className="flex flex-wrap items-start justify-between gap-4 pr-14">
            <BrandHomeLink />
            <ProfileMenu />
          </div>

          <nav
            aria-label="Breadcrumb"
            className="mt-8 hidden flex-wrap items-center gap-2 text-sm font-bold text-gray-400 md:flex"
          >
            <Link href="/" className="hover:text-yellow-300">
              Home
            </Link>
            <span>/</span>
            {movie.genres[0] ? (
              <>
                <Link
                  href={genreHref(movie.genres[0].name)}
                  className="hover:text-yellow-300"
                >
                  {movie.genres[0].name}
                </Link>
                <span>/</span>
              </>
            ) : null}
            <span className="min-w-0 text-yellow-300 [overflow-wrap:anywhere]">{movie.title}</span>
          </nav>

          <div className="mt-4 grid grid-cols-[4.75rem_minmax(0,1fr)] items-start gap-x-3 gap-y-4 md:mt-5 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] md:gap-x-8 lg:grid-cols-[280px_minmax(0,1fr)]">
            <div className="md:row-span-3">
              {poster ? (
                <MoviePosterViewer
                  src={posterUrl(movie.poster_path, "w780") ?? poster}
                  title={movie.title}
                >
                  <MoviePosterImage
                    eager
                    src={poster}
                    alt=""
                    sizes="(min-width: 1024px) 280px, (min-width: 768px) 240px, 76px"
                    className="object-cover"
                    fallbackMovieId={String(movie.id)}
                  />
                </MoviePosterViewer>
              ) : (
                <div className="flex aspect-[2/3] items-center justify-center rounded-lg bg-gray-900 text-center text-xs text-gray-400">
                  No poster
                </div>
              )}
            </div>

            <div>
              <h1 className="text-2xl font-black leading-tight [overflow-wrap:anywhere] sm:text-3xl md:text-4xl lg:text-5xl">{movie.title}</h1>

              {movie.tagline ? (
                <p className="mt-3 hidden text-xl text-gray-300 md:block">{movie.tagline}</p>
              ) : null}

              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm font-bold text-gray-300 md:mt-4">
                {releaseDate ? (
                  <>
                    <span className="md:hidden">{movie.release_date.slice(0, 4)}</span>
                    <span className="hidden md:inline">{releaseDate}</span>
                  </>
                ) : null}
                {runtime ? <span>{runtime}</span> : null}
                {movie.genres.map((genre) => (
                  <Link key={genre.id} href={genreHref(genre.name)} className="hidden hover:text-yellow-300 md:inline">
                    {genre.name}
                  </Link>
                ))}
              </div>

              <div className="mt-2 md:mt-4">
                <PopScoreDisplay
                  key={movie.id}
                  movieId={String(movie.id)}
                  initialScore={aggregateRating}
                  variant="detail"
                />
              </div>
            </div>

            <div className="col-span-2 max-w-2xl space-y-3 md:col-span-1 md:col-start-2">
              <MovieRatingSharePanel
                communityScore={
                  aggregateRating?.count ? aggregateRating.score : null
                }
                genreNames={filterGenreNames}
                movieId={String(movie.id)}
                movieTitle={movie.title}
                posterPath={movie.poster_path}
                rateHref={rateHref}
                releaseDate={movie.release_date}
                runtimeMinutes={movie.runtime}
              >
                <div className="flex flex-wrap gap-2 [&>*]:grow md:[&>*]:grow-0">
                  {trailer ? (
                    <TrailerModalButton
                      autoOpen={queryParams.trailer === "1"}
                      className={secondaryAction}
                      compactLabel
                      moviePath={moviePath}
                      movieTitle={movie.title}
                      trailerKey={trailer.key}
                      trailerTitle={trailer.name}
                    />
                  ) : null}
                  <AddToWatchlistButton
                    movie={{
                      genre: movie.genres[0]?.name,
                      genreNames: filterGenreNames,
                      movieId: String(movie.id),
                      movieTitle: movie.title,
                      posterPath: movie.poster_path,
                      releaseDate: movie.release_date,
                    }}
                    className={secondaryAction}
                    variant="detail"
                  />
                  <a href="#where-to-watch" className={secondaryAction}>
                    Where to Watch
                  </a>
                </div>
              </MovieRatingSharePanel>
            </div>

            <div className="col-span-2 min-w-0 md:col-span-1 md:col-start-2">
              {preview === overview ? (
                <p className="max-w-3xl text-base leading-relaxed text-gray-200 md:text-lg">{overview}</p>
              ) : (
                <>
                  <p className="hidden max-w-3xl text-lg leading-8 text-gray-200 md:block">{overview}</p>
                  <details className="group text-base leading-relaxed text-gray-200 md:hidden">
                    <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                      <span className="line-clamp-3 group-open:hidden">{preview}…</span>
                      <span className="inline-flex min-h-11 items-center text-sm font-bold text-yellow-300 underline underline-offset-4">
                        <span className="group-open:hidden">Read more</span>
                        <span className="hidden group-open:inline">Read less</span>
                      </span>
                    </summary>
                    <p>{overview}</p>
                  </details>
                </>
              )}

              <WhereToWatchSection watchProviders={watchProviders} region={watchRegion}
                lookupId={canCheck ? String(movie.id) : null} />

              {mainActors.length > 0 || directors.length > 0 ? (
                <div className="mt-8 grid gap-5 text-gray-200 sm:grid-cols-2">
                  {mainActors.length > 0 ? (
                    <div>
                      <h2 className="text-sm font-bold uppercase text-yellow-400">
                        Actors
                      </h2>
                      <p className="mt-2 leading-7">{mainActors.join(", ")}</p>
                    </div>
                  ) : null}

                  {directors.length > 0 ? (
                    <div>
                      <h2 className="text-sm font-bold uppercase text-yellow-400">
                        Director
                      </h2>
                      <p className="mt-2 leading-7">{directors.join(", ")}</p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {fanReviews.length > 0 ? (
            <section className="mt-10 rounded-3xl border border-yellow-400/20 bg-black/55 p-5 shadow-2xl shadow-yellow-400/10 backdrop-blur sm:p-7">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.28em] text-yellow-300">
                    Community
                  </p>
                  <h2 className="mt-2 text-2xl font-black text-white sm:text-3xl">
                    Fan Reviews
                  </h2>
                </div>
                <p className="text-sm font-bold text-gray-400">
                  Clean, spoiler-free thoughts from PopScore raters.
                </p>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                {fanReviews.map((review) => (
                  <article
                    key={review.id}
                    className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 shadow-xl shadow-black/30"
                  >
                    <div className="flex items-start gap-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-yellow-400/35 bg-yellow-400/10 text-2xl shadow-lg shadow-yellow-400/10">
                        <EmojiIcon emoji={review.avatar} size={28} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-black text-white">
                              <ProfileUsernameLink username={review.username}>
                                @{review.username}
                              </ProfileUsernameLink>
                            </h3>
                            <p className="text-xs font-bold text-gray-500">
                              {formatFanReviewDate(review.createdAt)}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 rounded-full border border-yellow-400/30 bg-yellow-400/10 px-3 py-1 text-right">
                            <Image
                              src={getPopScoreTitle(review.popscore).iconSrc}
                              alt=""
                              width={32}
                              height={32}
                              className="h-8 w-8 shrink-0 object-contain"
                            />
                            <div>
                            <p className="text-sm font-black text-yellow-300">
                              {review.popscore}%
                            </p>
                            <p className="text-[10px] font-black uppercase tracking-[0.12em] text-yellow-100">
                              {review.ratingLabel}
                            </p>
                            </div>
                          </div>
                        </div>
                        {hasSpoiler(review.reviewComment) ? <SpoilerText text={review.reviewComment}/> : <MovieReviewComment text={review.reviewComment} />}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {relatedDiscussions.length > 0 ? (
            <section className="mt-10 rounded-3xl border border-white/10 bg-white/[0.04] p-5">
              <h2 className="text-2xl font-black text-white">
                Related Discussions
              </h2>
              <div className="mt-4 grid gap-3">
                {relatedDiscussions.map((discussion) => (
                  <Link
                    key={discussion.id}
                    href={discussionHref(discussion)}
                    className="rounded-2xl border border-slate-800 bg-black/30 p-4 transition hover:border-yellow-400/50"
                  >
                    <span className="block font-black text-yellow-300">
                      {discussion.title}
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-gray-400">
                      {discussion.commentCount} comments about{" "}
                      {discussion.movieTitle}
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </section>
    </main>
  );
}
