import Link from "next/link";
import type { ReactNode } from "react";

import type { MovieSummary } from "@/lib/tmdb";

export function HomeShelf({ id, title, description, href, movies, renderMovie }: {
  id: string;
  title: string;
  description: string;
  href?: string;
  movies: MovieSummary[];
  renderMovie: (movie: MovieSummary) => ReactNode;
}) {


  function move(direction: number) {
    const element = document.getElementById(id);
    if (!element) return;
    const card = element.firstElementChild;
    const step = card ? card.getBoundingClientRect().width + 16 : element.clientWidth;
    const cardsPerPage = Math.max(1, Math.floor((element.clientWidth + 16) / step));
    element.scrollBy({
      left: direction * cardsPerPage * step,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  if (!movies.length) return null;

  return (
    <section aria-labelledby={`${id}-title`} className="min-w-0">
      <header className="mb-3 flex items-end justify-between gap-4 sm:mb-4">
        <div>
          <h2 id={`${id}-title`} className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h2>
          <p className="mt-1 text-sm text-slate-300">{description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {href && <Link prefetch={false} href={href} aria-label={`View All ${title}`} className="inline-flex min-h-11 items-center px-1 text-sm font-bold text-yellow-400 hover:text-yellow-200">View All</Link>}
          {movies.length > 2 && [-1, 1].map(direction => (
            <button key={direction} type="button" onClick={() => move(direction)} aria-controls={id}
              aria-label={`Scroll ${title} ${direction < 0 ? "left" : "right"}`}
              className={`hidden h-10 w-10 items-center justify-center rounded-full border border-white/15 text-lg hover:border-yellow-400 hover:text-yellow-400 ${movies.length > 6 ? "sm:flex" : "sm:flex xl:hidden"}`}>
              {direction < 0 ? "‹" : "›"}
            </button>
          ))}
        </div>
      </header>
      <div id={id} role="group" aria-label={`${title} movies`} tabIndex={0}
        className="home-scroll grid auto-cols-[42%] grid-flow-col snap-x snap-proximity gap-4 overflow-x-auto px-1 pb-2 pt-1 sm:auto-cols-[26%] lg:auto-cols-[calc((100%-4rem)/5)] xl:auto-cols-[calc((100%-5rem)/6)]">
        {movies.map(renderMovie)}
      </div>
    </section>
  );
}
