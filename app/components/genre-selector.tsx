"use client";

import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";
import { MOVIE_GENRE_FILTERS } from "@/lib/tmdb";

export default function GenreSelector({ active, genres = MOVIE_GENRE_FILTERS, hrefForGenre, onSelect, beforeToggle, afterToggle, className, toolbarClassName, includeAllMovies = true, allLabel = "All Movies", showSelected = false }: {
  active?: string;
  genres?: readonly { id: string; name: string }[];
  hrefForGenre?: (id?: string) => string;
  onSelect?: (id?: string) => void;
  beforeToggle?: ReactNode;
  afterToggle?: ReactNode;
  className?: string;
  toolbarClassName?: string;
  allLabel?: string;
  showSelected?: boolean;
  includeAllMovies?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <nav aria-label="Filter movies by genre" className={className}>
      <div className={toolbarClassName}>
        {beforeToggle}
        <button ref={toggle} type="button" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(value => !value)}
          className="min-h-11 justify-self-start whitespace-nowrap rounded-full border border-white/15 px-2.5 text-xs font-bold text-slate-200 hover:border-yellow-400 hover:text-yellow-300 sm:px-3 sm:text-sm lg:col-start-1 lg:row-start-1">
          {showSelected ? genres.find(g => g.id === active)?.name ?? "All Genres" : "All Genres"} <span aria-hidden="true">{open ? "−" : "+"}</span>
        </button>
        {afterToggle}
      </div>
      <div id={menuId} hidden={!open} className="mt-3">
        <div className="flex flex-wrap gap-2">
          {(includeAllMovies ? [{ id: "", name: allLabel }, ...genres] : genres).map(({ id, name }) => {
            const value = id || undefined;
            const selected = value === active;
            const style = `inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-bold ${selected ? "border-yellow-400 bg-yellow-400 text-slate-950" : "border-white/15 text-slate-200 hover:border-yellow-400 hover:text-yellow-300"}`;
            const select = () => {
              setOpen(false);
              if (onSelect) {
                onSelect(value);
                toggle.current?.focus();
              }
            };
            return hrefForGenre
              ? <Link key={id} href={hrefForGenre(value)} prefetch={false} onClick={select} aria-current={selected ? "true" : undefined} className={style}>{name}</Link>
              : <button key={id} type="button" onClick={select} aria-pressed={selected} className={style}>{name}</button>;
          })}
        </div>
      </div>
    </nav>
  );
}
